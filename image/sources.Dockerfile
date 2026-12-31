# image/out のイメージに入っているソフトの、ソースとライセンス文を集める。
# 出力: packages.tsv、sources/（パッケージごとのソース・パッチ・ビルド手順）、licenses/
FROM alpine:3.25.1@sha256:deacde40308b959536d03736c06b3d40e090189155a25fe244ec5c606cf9dc2e AS sources
RUN apk add --no-cache abuild cpio curl git tar xz
COPY out/initramfs.gz sources.sh /
# ビルド手順は 32bit x86 向けとして読む。取得は Alpine の控えを先に見る
ENV CHOST=i586-alpine-linux-musl DISTFILES_MIRROR=https://distfiles.alpinelinux.org/distfiles/v3.25
RUN --mount=type=cache,target=/cache sh /sources.sh

FROM scratch
COPY --from=sources /out /
