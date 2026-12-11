#!/bin/sh
# Make room on GitHub's runner for a Firefox build and add swap.
set -eux
sudo rm -rf /usr/share/dotnet /usr/local/lib/android /opt/ghc /usr/local/.ghcup /opt/hostedtoolcache \
  /usr/local/share/boost /usr/share/swift /usr/lib/jvm /usr/local/share/powershell /usr/local/share/chromium \
  /opt/microsoft /opt/google /opt/az /usr/local/julia* /usr/share/miniconda
sudo docker system prune --all --force || true
sudo swapoff -a || true
sudo rm -f /mnt/swapfile /swapfile
sudo fallocate -l "${1:-16G}" /mnt/swapfile
sudo chmod 600 /mnt/swapfile
sudo mkswap /mnt/swapfile
sudo swapon /mnt/swapfile
df -h / /mnt
free -h
