---
title: Proxmox VE
description: Run the app on Proxmox, in a virtual machine or an LXC container.
sidebar:
  label: Proxmox
---

:::note[Partly tested]
Tested in a **privileged** LXC container with Debian 13 and Docker 29 on Proxmox VE 9. The virtual
machine and the unprivileged container with ID mapping are written from Proxmox's documentation and
not tested yet.
:::

Proxmox doesn't run Docker itself, so the app goes into a guest: a virtual machine or an LXC
container. Proxmox recommends a **VM** for Docker. Docker in an **LXC** container is popular because
it's lighter and can reach the host's disks directly, but it isn't officially supported.

## Option 1: a virtual machine

1. Create a VM with Debian 13 (1–2 cores and 1–2 GB of RAM are plenty) and install Docker as in the
   [Linux guide](/files/install/linux/).
2. Make the photos available inside the VM:
   - **From a NAS:** mount its share over NFS or SMB, for example at `/mnt/photos`.
   - **From the Proxmox host's disks:** use virtiofs (Proxmox 8.4+). Add the folder in **Datacenter →
     Directory Mappings**, then in the VM **Hardware → Add → Virtiofs**. Inside the VM:
     `mount -t virtiofs <mapping-id> /mnt/photos`.
3. Continue with the [Docker Compose guide](/files/install/), using `/mnt/photos:/files`.

## Option 2: an LXC container

1. Create an **unprivileged** container with Debian 13.
2. In **Options → Features**, turn on **nesting** and **keyctl**. Docker needs them.
3. Pass the photo folder from the host into the container. On the host:

   ```sh
   pct set <ctid> -mp0 /tank/photos,mp=/mnt/photos
   ```

4. Install Docker inside the container as in the [Linux guide](/files/install/linux/), and use
   `/mnt/photos:/files` in the compose file.

### User IDs in an unprivileged container

An unprivileged container shifts user IDs by 100000: user `1000` inside is user `101000` on the host.
The app inside runs as `1000`, so on the host the photos must be accessible to `101000`. Choose one:

- **Simplest:** make the shifted user the folder's owner on the host:
  `chown -R 101000:101000 /tank/photos`. This only suits folders that nothing else on the host uses.
- **Proxmox 9.2+:** map the user through on the mount point, so files keep their real owner:

  ```text title="/etc/pve/lxc/<ctid>.conf"
  mp0: /tank/photos,mp=/mnt/photos,idmap=u:1000:1000:1;g:1000:1000:1
  ```

- **Older versions:** the classic `lxc.idmap` lines plus `root:1000:1` in `/etc/subuid` and
  `/etc/subgid`. See [Unprivileged LXC containers](https://pve.proxmox.com/wiki/Unprivileged_LXC_containers).

For [read-only mode](/files/guides/read-only/), add `,ro=1` to the mount point as well.

## Updating

Inside the guest, as on [Linux](/files/install/linux/): `docker compose pull && docker compose up -d`.
