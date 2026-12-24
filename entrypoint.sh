#!/bin/sh
cat > /etc/sing-box.json <<JSON
{"log":{"level":"warn"},"inbounds":[{"type":"socks","tag":"in","listen":"127.0.0.1","listen_port":1080}],"outbounds":[{"type":"vless","tag":"out","server":"$SB_SERVER","server_port":$SB_PORT,"uuid":"$SB_UUID","flow":"xtls-rprx-vision","tls":{"enabled":true,"server_name":"$SB_SNI","insecure":true,"utls":{"enabled":true,"fingerprint":"chrome"}}}]}
JSON
cat > /etc/mtg.toml <<TOML
secret = "$MTG_SECRET"
bind-to = "0.0.0.0:3128"
prefer-ip = "only-ipv4"
tolerate-time-skewness = "15s"
proxy = "socks5://127.0.0.1:1080"
TOML
sing-box run -c /etc/sing-box.json &
sleep 2
exec mtg run /etc/mtg.toml
