FROM alpine:3.20
RUN apk add --no-cache curl tar
RUN curl -sL https://github.com/9seconds/mtg/releases/download/v2.1.7/mtg-2.1.7-linux-amd64.tar.gz | tar xz -C /tmp && install -m755 /tmp/mtg-2.1.7-linux-amd64/mtg /usr/local/bin/mtg
RUN curl -sL https://github.com/SagerNet/sing-box/releases/download/v1.11.15/sing-box-1.11.15-linux-amd64.tar.gz | tar xz -C /tmp && install -m755 /tmp/sing-box-1.11.15-linux-amd64/sing-box /usr/local/bin/sing-box
COPY entrypoint.sh /entrypoint.sh
RUN chmod +x /entrypoint.sh
CMD ["/entrypoint.sh"]
