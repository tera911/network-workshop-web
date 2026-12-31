# ブラウザ上の v86 で起動する 32bit の Alpine Linux を作る。出力: vmlinuz と initramfs.gz
FROM alpine:3.25.1@sha256:deacde40308b959536d03736c06b3d40e090189155a25fe244ec5c606cf9dc2e AS agent
RUN apk add --no-cache gcc musl-dev linux-headers
COPY agent.c /
RUN gcc -Os -Wall -static -s -o /agent /agent.c

FROM alpine:3.25.1@sha256:deacde40308b959536d03736c06b3d40e090189155a25fe244ec5c606cf9dc2e AS kernel
RUN apk add --no-cache linux-virt
RUN set -e; K=$(ls /lib/modules); mkdir -p /out/lib/modules/$K; cd /lib/modules/$K; \
  for m in af_packet veth bridge 8021q nf_tables nf_conntrack nft_ct nft_masq nft_nat nft_redir nft_chain_nat nft_reject_ipv4 nft_reject_inet nft_log wireguard; do \
    modprobe -S $K -D $m | awk '$1=="insmod"{print $2}'; done | sort -u | sed "s|^/lib/modules/$K/||" > /list; \
  cat /list; tar cf - -T /list modules.order modules.builtin modules.builtin.modinfo | tar xf - -C /out/lib/modules/$K; depmod -b /out $K

FROM alpine:3.25.1@sha256:deacde40308b959536d03736c06b3d40e090189155a25fe244ec5c606cf9dc2e AS root
RUN apk add --no-cache iproute2 iputils-ping tcpdump nftables frr dnsmasq wireguard-tools-wg cpio \
  && cd /usr/lib/frr && ls && find . -type f ! -name mgmtd ! -name zebra ! -name ospfd ! -name '*.so*' -delete \
  && rm -rf /usr/share/man /usr/share/doc /usr/share/yang /var/cache/apk/* /etc/apk/keys
COPY --from=agent /agent /sbin/agent
COPY --from=kernel /out/lib/modules /lib/modules
COPY init /init
COPY shrc /etc/shrc
COPY bin/ /usr/local/bin/
RUN chmod +x /init /usr/local/bin/* && mkdir -p /nodes && du -sh /usr /lib /etc \
  && cd / && find . -xdev \( -path ./proc -o -path ./sys -o -path ./dev -o -path ./.dockerenv \) -prune -o -print | cpio -o -H newc 2>/dev/null | gzip -1 > /tmp/i.gz && ls -la /tmp/i.gz

FROM scratch
COPY --from=kernel /boot/vmlinuz-virt /vmlinuz
COPY --from=root /tmp/i.gz /initramfs.gz
