---
title: HTTPS and remote access
description: Using the app outside your home network, and serving it over HTTPS.
---

At home, `http://your-server:3000` is enough. HTTPS becomes worth setting up when you:

- want to open the app from outside your home network;
- want phones to install it as a full app (some browsers require HTTPS for that);
- share the network with people you don't fully trust.

:::danger[Don't simply forward the port]
Opening port 3000 on your router puts the sign-in page on the internet, unencrypted. Passwords and
photos would travel in plain text. Use one of the options below.
:::

## Option 1: a VPN (simplest and safest)

Connect to your home network with a VPN, then use the usual local address. Many routers and NAS systems
have a WireGuard or OpenVPN server built in, and mesh VPN services such as Tailscale take a few
minutes to set up. Nothing is exposed to the internet, and the app needs no changes.

## Option 2: your NAS's reverse proxy

Most NAS systems can put an HTTPS address in front of a container and get a free Let's Encrypt
certificate for it:

- **Synology:** Control Panel → Login Portal → Advanced → Reverse Proxy, plus a certificate in
  Control Panel → Security → Certificate.
- **QNAP:** Control Panel → Network & File Services → Network Access → Reverse Proxy.
- **Unraid, TrueNAS, OpenMediaVault and others:** run a reverse proxy container, such as
  [Caddy](https://caddyserver.com/) or Nginx Proxy Manager.

Point the proxy at `http://<server-ip>:3000`. The app needs no special settings behind a proxy, and
video seeking works through any standard proxy.

## Option 3: Caddy with your own domain

[Caddy](https://caddyserver.com/) obtains and renews certificates by itself. If you have a domain that
points to your public IP, and ports 80 and 443 are forwarded to the server:

```yaml title="docker-compose.yml"
services:
  files:
    image: {{IMAGE}}:latest
    restart: unless-stopped
    user: "1000:1000"
    environment:
      SETUP_CODE: auto
    volumes:
      - /volume1/photo:/files
      - ./cache:/cache
      - ./data:/data

  caddy:
    image: caddy:2
    restart: unless-stopped
    ports:
      - "80:80"
      - "443:443"
    volumes:
      - ./Caddyfile:/etc/caddy/Caddyfile
      - ./caddy:/data
```

```text title="Caddyfile"
photos.example.com {
    reverse_proxy files:3000
}
```

The `files` service no longer needs `ports:`, because Caddy reaches it over the internal Docker network.

### HTTPS only inside your home network

A certificate can also be issued for an address that only resolves at home, for example
`photos.example.com` → `192.168.1.10`. Let's Encrypt can't reach such a server, so you prove you own the domain
through DNS instead (the *DNS-01 challenge*). This needs a DNS provider with an API that Caddy
supports, such as Cloudflare, and a Caddy build with that provider's plugin. See
[Caddy's documentation on DNS challenges](https://caddyserver.com/docs/automatic-https#dns-challenge).
