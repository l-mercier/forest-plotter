#!/bin/zsh
# Plotter Studio — double-click launcher.
# Downloads the Node runtime on first run (not versioned: >100 MB).
cd "$(dirname "$0")"
if [ ! -x runtime/node ]; then
  echo "Première exécution : téléchargement de Node.js…"
  mkdir -p runtime
  ARCH=$(uname -m); [ "$ARCH" = "x86_64" ] && ARCH=x64 || ARCH=arm64
  curl -L "https://nodejs.org/dist/v22.14.0/node-v22.14.0-darwin-$ARCH.tar.gz" | \
    tar xz -C runtime --strip-components 2 "node-v22.14.0-darwin-$ARCH/bin/node"
  chmod +x runtime/node
fi
echo "Plotter Studio — http://localhost:3434"
( sleep 1.2 && open "http://localhost:3434" ) &
exec ./runtime/node server.js
