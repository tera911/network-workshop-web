// ブラウザと Linux の間の中継役。
// 1 本の virtio console に、端末・コマンド実行・パケット記録を相乗りさせる。
// フレーム: 種別(1) チャネル(1) 長さ(2, LE) 本体
//   受信: N=機器を作る O=端末を開く X=コマンド実行 I=入力 R=端末サイズ C=閉じる
//   送信: D=出力 E=終了 P=パケット B=起動完了
#define _GNU_SOURCE
#include <arpa/inet.h>
#include <errno.h>
#include <fcntl.h>
#include <linux/if_packet.h>
#include <net/ethernet.h>
#include <net/if.h>
#include <poll.h>
#include <pty.h>
#include <sched.h>
#include <signal.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/ioctl.h>
#include <sys/mount.h>
#include <sys/socket.h>
#include <sys/stat.h>
#include <sys/wait.h>
#include <termios.h>
#include <time.h>
#include <unistd.h>

#define MAX_NODES 24
#define MAX_CH 256
#define SNAP 160
#define PACKETS_PER_SEC 400

struct node { char name[32]; pid_t pid; int cap; };
static struct node nodes[MAX_NODES];
static int node_count;
static int ch_fd[MAX_CH];
static pid_t ch_pid[MAX_CH];
static int port;

static void write_all(int fd, const void *buf, size_t len) {
    const char *p = buf;
    while (len) {
        ssize_t n = write(fd, p, len);
        if (n < 0) {
            if (errno == EINTR) continue;
            if (errno == EAGAIN) { struct pollfd w = {fd, POLLOUT, 0}; poll(&w, 1, 1000); continue; }
            return;
        }
        p += n; len -= n;
    }
}

static void send_frame(char type, unsigned char ch, const void *body, unsigned len) {
    unsigned char out[4 + 4096];
    out[0] = type; out[1] = ch; out[2] = len & 255; out[3] = len >> 8;
    memcpy(out + 4, body, len);
    write_all(port, out, len + 4);
}

static struct node *find_node(const char *name) {
    // 外した機器も配列に残るので、同じ名前なら新しい方を選ぶ
    for (int i = node_count - 1; i >= 0; i--) if (!strcmp(nodes[i].name, name)) return &nodes[i];
    return NULL;
}

// 機器ごとの CPU とメモリを数えるため、プロセスを機器の cgroup に入れる
static void join_cgroup(const char *name, pid_t pid) {
    char path[96];
    snprintf(path, sizeof path, "/sys/fs/cgroup/nodes/%s/cgroup.procs", name);
    int fd = open(path, O_WRONLY | O_CLOEXEC);
    if (fd >= 0) { dprintf(fd, "%d", pid); close(fd); }
}

static void enter_ns(pid_t pid, const char *kind) {
    char path[64];
    snprintf(path, sizeof path, "/proc/%d/ns/%s", pid, kind);
    int fd = open(path, O_RDONLY | O_CLOEXEC);
    if (fd >= 0) { setns(fd, 0); close(fd); }
}

// 機器の中の最初のプロセス。書き込むフォルダだけを機器ごとに分ける。
static __attribute__((noreturn)) int node_init(void *arg) {
    const char *name = arg;
    static const char *own[] = {"etc", "root", "run", "tmp", "var"};
    sethostname(name, strlen(name));
    mount(NULL, "/", NULL, MS_REC | MS_PRIVATE, NULL);
    for (unsigned i = 0; i < sizeof own / sizeof *own; i++) {
        char src[96], dst[16];
        snprintf(src, sizeof src, "/nodes/%s/%s", name, own[i]);
        snprintf(dst, sizeof dst, "/%s", own[i]);
        mount(src, dst, NULL, MS_BIND, NULL);
    }
    mount("proc", "/proc", "proc", 0, NULL);
    for (int fd = 0; fd < 1024; fd++) close(fd);
    open("/dev/null", O_RDWR); dup(0); dup(0);
    signal(SIGCHLD, SIG_DFL);
    for (;;) if (waitpid(-1, NULL, 0) < 0) usleep(200000);
}

static int open_capture(pid_t pid) {
    int home = open("/proc/self/ns/net", O_RDONLY | O_CLOEXEC);
    enter_ns(pid, "net");
    int s = socket(AF_PACKET, SOCK_RAW | SOCK_NONBLOCK | SOCK_CLOEXEC, htons(ETH_P_ALL));
    int on = 1;
    setsockopt(s, SOL_SOCKET, SO_TIMESTAMPNS, &on, sizeof on);
    setsockopt(s, SOL_PACKET, PACKET_AUXDATA, &on, sizeof on);
    setns(home, CLONE_NEWNET);
    close(home);
    return s;
}

static void create_node(unsigned char ch, const char *name) {
    char cmd[256];
    if (node_count == MAX_NODES || strlen(name) >= sizeof nodes[0].name) { send_frame('E', ch, "\1", 1); return; }
    snprintf(cmd, sizeof cmd,
             "d=/nodes/%s; mkdir -p /sys/fs/cgroup/nodes/%s $d/tmp $d/run $d/var && cp -a /etc /root $d/ && cp -a /var/lib /var/log $d/var/ 2>/dev/null; "
             "ln -s /run $d/var/run; ln -s /tmp $d/var/tmp; chmod 1777 $d/tmp", name, name);
    system(cmd);
    struct node *n = &nodes[node_count];
    strcpy(n->name, name);
    char *stack = malloc(65536);
    n->pid = clone(node_init, stack + 65536, CLONE_NEWNET | CLONE_NEWUTS | CLONE_NEWNS | CLONE_NEWPID | SIGCHLD, n->name);
    if (n->pid < 0) { send_frame('E', ch, "\1", 1); return; }
    join_cgroup(n->name, n->pid);
    n->cap = open_capture(n->pid);
    node_count++;
    snprintf(cmd, sizeof cmd, "ip netns attach %s %d; ip -n %s link set lo up", name, n->pid, name);
    int status = system(cmd);
    unsigned char code = WEXITSTATUS(status);
    send_frame('E', ch, &code, 1);
}

// 本体: 機器名 \0 コマンド（端末なら空）。機器名が空なら土台の Linux で動かす。
static void start_process(unsigned char ch, char *body, int tty) {
    char *command = body + strlen(body) + 1;
    struct node *n = *body ? find_node(body) : NULL;
    if (*body && !n) { send_frame('E', ch, "\177", 1); return; }
    int fd, pair[2];
    pid_t pid;
    if (tty) {
        struct winsize ws = {.ws_row = 24, .ws_col = 80};
        pid = forkpty(&fd, NULL, NULL, &ws);
    } else {
        pipe2(pair, O_CLOEXEC);
        pid = fork();
        if (!pid) { dup2(open("/dev/null", O_RDONLY), 0); dup2(pair[1], 1); dup2(pair[1], 2); setsid(); }
        else { close(pair[1]); fd = pair[0]; }
    }
    if (!pid) {
        signal(SIGPIPE, SIG_DFL);
        if (n) {
            join_cgroup(n->name, getpid());
            enter_ns(n->pid, "net"); enter_ns(n->pid, "uts"); enter_ns(n->pid, "pid"); enter_ns(n->pid, "mnt");
        }
        pid_t child = fork();
        if (child) {
            int st;
            signal(SIGINT, SIG_IGN); signal(SIGQUIT, SIG_IGN); signal(SIGTSTP, SIG_IGN);
            while (waitpid(child, &st, 0) < 0 && errno == EINTR);
            _exit(WIFEXITED(st) ? WEXITSTATUS(st) : 128 + WTERMSIG(st));
        }
        chdir("/root");
        setenv("HOME", "/root", 1);
        setenv("PATH", "/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin", 1);
        setenv("TERM", "xterm-256color", 1);
        setenv("LANG", "C.UTF-8", 1);
        setenv("ENV", "/etc/shrc", 1);
        if (tty) execl("/bin/sh", "sh", "-i", NULL);
        else execl("/bin/sh", "sh", "-c", command, NULL);
        _exit(127);
    }
    fcntl(fd, F_SETFL, O_NONBLOCK);
    fcntl(fd, F_SETFD, FD_CLOEXEC);
    ch_fd[ch] = fd;
    ch_pid[ch] = pid;
}

static void finish_channel(unsigned char ch) {
    int st = 0;
    close(ch_fd[ch]);
    ch_fd[ch] = -1;
    waitpid(ch_pid[ch], &st, 0);
    unsigned char code = WIFEXITED(st) ? WEXITSTATUS(st) : 255;
    send_frame('E', ch, &code, 1);
}

static void handle(char type, unsigned char ch, char *body, unsigned len) {
    body[len] = 0;
    body[len + 1] = 0;
    switch (type) {
    case 'N': create_node(ch, body); break;
    case 'O': start_process(ch, body, 1); break;
    case 'X': start_process(ch, body, 0); break;
    case 'I': if (ch_fd[ch] >= 0) write_all(ch_fd[ch], body, len); break;
    case 'C': if (ch_fd[ch] >= 0) { kill(-ch_pid[ch], SIGHUP); } break;
    case 'R':
        if (ch_fd[ch] >= 0) {
            unsigned char *u = (unsigned char *)body;
            struct winsize ws = {.ws_col = u[0] | u[1] << 8, .ws_row = u[2] | u[3] << 8};
            ioctl(ch_fd[ch], TIOCSWINSZ, &ws);
        }
        break;
    }
}

// 本体: 機器番号(1) 向き(1: PACKET_HOST などの値) VLAN(2) 秒(4) ナノ秒(4) 元の長さ(2) IF 名(16) 先頭のバイト列
static void forward_packets(int index) {
    static time_t second;
    static int budget;
    for (int i = 0; i < 32; i++) {
        unsigned char out[30 + SNAP] = {0};
        struct sockaddr_ll from;
        struct iovec iov = {out + 30, SNAP};
        union { char buf[256]; struct cmsghdr align; } ctl;
        struct msghdr msg = {&from, sizeof from, &iov, 1, ctl.buf, sizeof ctl.buf, 0};
        ssize_t n = recvmsg(nodes[index].cap, &msg, MSG_TRUNC);
        if (n < 0) return;
        struct timespec ts = {0};
        unsigned short vlan = 0;
        for (struct cmsghdr *c = CMSG_FIRSTHDR(&msg); c; c = CMSG_NXTHDR(&msg, c)) {
            if (c->cmsg_level == SOL_SOCKET && c->cmsg_type == SCM_TIMESTAMPNS) memcpy(&ts, CMSG_DATA(c), sizeof ts);
            if (c->cmsg_level == SOL_PACKET && c->cmsg_type == PACKET_AUXDATA) {
                struct tpacket_auxdata aux;
                memcpy(&aux, CMSG_DATA(c), sizeof aux);
                if (aux.tp_status & TP_STATUS_VLAN_VALID) vlan = aux.tp_vlan_tci & 4095;
            }
        }
        struct ifreq ifr = {.ifr_ifindex = from.sll_ifindex};
        if (ioctl(nodes[index].cap, SIOCGIFNAME, &ifr) < 0 || !strcmp(ifr.ifr_name, "lo")) continue;
        if (ts.tv_sec != second) { second = ts.tv_sec; budget = PACKETS_PER_SEC; }
        if (budget-- <= 0) continue;
        unsigned sec = ts.tv_sec, nsec = ts.tv_nsec;
        out[0] = index;
        out[1] = from.sll_pkttype;
        memcpy(out + 2, &vlan, 2);
        memcpy(out + 4, &sec, 4);
        memcpy(out + 8, &nsec, 4);
        unsigned short orig = n;
        memcpy(out + 12, &orig, 2);
        memcpy(out + 14, ifr.ifr_name, 16);
        send_frame('P', 0, out, 30 + (n < SNAP ? n : SNAP));
    }
}

int main(int argc, char **argv) {
    static char in[70000];
    unsigned have = 0;
    port = open(argc > 1 ? argv[1] : "/dev/hvc0", O_RDWR | O_NOCTTY | O_CLOEXEC);
    struct termios t;
    tcgetattr(port, &t);
    cfmakeraw(&t);
    tcsetattr(port, TCSANOW, &t);
    signal(SIGPIPE, SIG_IGN);
    for (int i = 0; i < MAX_CH; i++) ch_fd[i] = -1;
    send_frame('B', 0, "ready", 5);
    for (;;) {
        struct pollfd fds[1 + MAX_NODES + MAX_CH];
        int ref[1 + MAX_NODES + MAX_CH], count = 1;
        fds[0] = (struct pollfd){port, POLLIN, 0};
        for (int i = 0; i < node_count; i++) { ref[count] = i; fds[count++] = (struct pollfd){nodes[i].cap, POLLIN, 0}; }
        int first_ch = count;
        for (int i = 0; i < MAX_CH; i++) if (ch_fd[i] >= 0) { ref[count] = i; fds[count++] = (struct pollfd){ch_fd[i], POLLIN, 0}; }
        if (poll(fds, count, -1) < 0) continue;
        for (int i = 1; i < first_ch; i++) if (fds[i].revents) forward_packets(ref[i]);
        for (int i = first_ch; i < count; i++) {
            if (!fds[i].revents) continue;
            char buf[4096];
            ssize_t n = read(fds[i].fd, buf, sizeof buf);
            if (n > 0) send_frame('D', ref[i], buf, n);
            else if (n == 0 || (errno != EAGAIN && errno != EINTR)) finish_channel(ref[i]);
        }
        if (fds[0].revents & POLLIN) {
            ssize_t n = read(port, in + have, 4096);
            if (n > 0) have += n;
            unsigned at = 0;
            while (have - at >= 4) {
                unsigned len = (unsigned char)in[at + 2] | (unsigned char)in[at + 3] << 8;
                if (have - at < 4 + len) break;
                static char body[65538];
                memcpy(body, in + at + 4, len);
                handle(in[at], in[at + 1], body, len);
                at += 4 + len;
            }
            memmove(in, in + at, have - at);
            have -= at;
        }
    }
}
