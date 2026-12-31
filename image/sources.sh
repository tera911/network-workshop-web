set -eu
APORTS=https://gitlab.alpinelinux.org/alpine/aports/-/archive
V86=3d290f2
SEABIOS=rel-1.16.2
mkdir -p /image /out/sources /out/licenses
(cd /image && gzip -dc /initramfs.gz | cpio -idm 2>/dev/null)

# 1 行 = パッケージ、版、ライセンス、ソースの名前、aports のコミット
fields='BEGIN { RS = ""; FS = "\n"; OFS = "\t" }
  { delete f; for (i = 1; i <= NF; i++) f[substr($i, 1, 1)] = substr($i, 3) }
  want == "" || (f["P"] == want && f["V"] == version) { print f["P"], f["V"], f["L"], f["o"], f["c"] }'
kernel=$(ls /image/lib/modules)
kernel=${kernel%-virt}
kernel=${kernel%-*}-r${kernel##*-}
{
  awk "$fields" /image/lib/apk/db/installed
  curl -fsSL https://dl-cdn.alpinelinux.org/alpine/v3.25/main/x86/APKINDEX.tar.gz | tar xzO APKINDEX | awk -v want=linux-virt -v version="$kernel" "$fields"
} > /out/packages.tsv
grep -q '^linux-virt' /out/packages.tsv || { echo "linux-virt $kernel が配布元の一覧にない。イメージを作り直してから実行する"; exit 1; }

# ソースに入っているライセンス文を 1 つのファイルにまとめる
collect() { # ソースの名前 展開した場所
  find "$2" -maxdepth 4 -type f \( -path '*/LICENSES/*' -o -path '*/doc/licenses/*' -o -iname 'copying*' -o -iname 'licen[sc]e*' -o -iname 'copyright*' -o -iname 'notice*' \) ! -name '*.py' ! -name '*.sh' ! -name '*.h' ! -name '*.c' | sort | while read -r file; do
    printf '===== %s =====\n\n' "${file#"$2"/}"; cat "$file"; printf '\n\n'
  done > "/out/licenses/$1.txt"
  [ -s "/out/licenses/$1.txt" ] || rm "/out/licenses/$1.txt"
}

fetch_package() { # ソースの名前 コミット
  dist=/cache/$1-$2
  mkdir -p "$dist"
  for repo in main community; do
    curl -fsSL --retry 3 "$APORTS/$2/a.tar.gz?path=$repo/$1" | tar xz -C /tmp 2>/dev/null || true
    [ -f "/tmp/aports-$2-$repo-$1/$repo/$1/APKBUILD" ] && break
  done
  mv "/tmp/aports-$2-$repo-$1/$repo/$1" "/out/sources/$1"
  cd "/out/sources/$1"
  export SRCDEST="$dist"
  abuild -F fetch || abuild -F fetch || abuild -F fetch
  abuild -F verify unpack
  collect "$1" "$PWD/src"
  rm -rf src
  find "$dist" -type f -exec cp {} . \;
}
cut -f4,5 /out/packages.tsv | sort -u > /tmp/origins
for part in 0 1 2 3 4 5; do
  awk -v part=$part 'NR % 6 == part' /tmp/origins | while read -r origin commit; do fetch_package "$origin" "$commit" < /dev/null; done &
  jobs="${jobs:-} $!"
done
for job in $jobs; do wait "$job"; done

# ソースにライセンス文がないパッケージには、宣言されているライセンスの全文を付ける
mkdir /tmp/texts
tar xJf /out/sources/linux-lts/linux-*.tar.xz -C /tmp/texts --strip-components 3 --wildcards '*/LICENSES/preferred/GPL-2.0' '*/LICENSES/preferred/MIT'
curl -fsSL --retry 3 https://www.mozilla.org/media/MPL/2.0/index.txt -o /tmp/texts/MPL-2.0
sort -u -t "$(printf '\t')" -k4,4 /out/packages.tsv | while IFS="$(printf '\t')" read -r _ _ license origin _; do
  [ -f "/out/licenses/$origin.txt" ] && continue
  printf 'The source of this package contains no license file. Its declared license is: %s\n\n' "$license" > "/out/licenses/$origin.txt"
  for name in $license; do
    case $name in AND) ;; *) cat "/tmp/texts/${name%-only}" >> "/out/licenses/$origin.txt" ;; esac
  done
done

git clone -q --depth 1 -b $SEABIOS https://github.com/coreboot/seabios.git /tmp/seabios
mkdir /out/sources/seabios /tmp/v86
git -C /tmp/seabios archive --prefix=seabios/ $SEABIOS | gzip > /out/sources/seabios/seabios-$SEABIOS.tar.gz
collect seabios /tmp/seabios
curl -fsSL https://github.com/copy/v86/archive/$V86.tar.gz | tar xz -C /tmp/v86 --strip-components 1
cp /tmp/v86/bios/fetch-and-build-seabios.sh /tmp/v86/bios/seabios.config /out/sources/seabios/
sha256sum /tmp/v86/bios/seabios.bin /tmp/v86/bios/vgabios.bin > /out/seabios.sha256
{
  cat /tmp/v86/LICENSE; printf '\n\n===== LICENSE.MIT =====\n\n'; cat /tmp/v86/LICENSE.MIT
  for file in softfloat/softfloat.c zstd/zstddeclib.c; do printf '\n\n===== lib/%s =====\n\n' $file; head -60 /tmp/v86/lib/$file; done
} > /out/licenses/v86.txt
