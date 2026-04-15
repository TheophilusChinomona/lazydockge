<div align="center" width="100%">
    <img src="./frontend/public/icon.svg" width="128" alt="" />
</div>

# lazydockge

A lightweight docker-compose UI with git-repo stacks and Traefik domain mapping.

**Forked from [louislam/dockge](https://github.com/louislam/dockge)** — all credit for the original design and codebase goes to louislam and contributors.

[![GitHub Repo stars](https://img.shields.io/github/stars/TheophilusChinomona/lazydockge?logo=github&style=flat)](https://github.com/TheophilusChinomona/lazydockge)

<img src="https://github.com/louislam/dockge/assets/1336778/26a583e1-ecb1-4a8d-aedf-76157d714ad7" width="900" alt="" />

## ⭐ Features (v0.1)

All original Dockge features plus:

- 🗂️ **Git-repo backed stacks** — clone a public GitHub repo as a stack, auto-redeploy via GitHub webhook
- 🌐 **Traefik domain mapping** — per-stack form generates `compose.override.yaml` with Traefik labels
- 📙 **File based structure** — stacks are plain compose files on disk, no state database

## Upstream Features

- 🧑‍💼 Manage your `compose.yaml` files
  - Create/Edit/Start/Stop/Restart/Delete
  - Update Docker Images
- ⌨️ Interactive Editor for `compose.yaml`
- 🦦 Interactive Web Terminal
- 🕷️ Multiple agents support — manage multiple stacks from different Docker hosts in one interface
- 🏪 Convert `docker run ...` commands into `compose.yaml`
- 🚄 Reactive — progress and terminal output are in real-time
- 🐣 Easy-to-use & fancy UI

## 🔧 How to Install

Requirements:
- [Docker](https://docs.docker.com/engine/install/) 20+ / Podman
- (Podman only) podman-docker (Debian: `apt install podman-docker`)
- OS:
  - Major Linux distros that can run Docker/Podman such as:
     - ✅ Ubuntu
