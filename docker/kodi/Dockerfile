# Kodi 21 (Omega) headless under Xvfb, for development only.
FROM debian:trixie-slim

ENV DEBIAN_FRONTEND=noninteractive
RUN apt-get update \
 && apt-get install -y --no-install-recommends kodi xvfb xauth pulseaudio libgl1-mesa-dri ca-certificates curl \
 && rm -rf /var/lib/apt/lists/*

RUN useradd --create-home --uid 1000 kodi \
 && mkdir -p /home/kodi/.kodi/addons /home/kodi/.kodi/userdata \
 && chown -R kodi:kodi /home/kodi/.kodi

COPY userdata/ /opt/kodi-seed/
COPY --chmod=0755 entrypoint.sh /usr/local/bin/entrypoint.sh
RUN chmod -R u=rwX,go=rX /opt/kodi-seed

USER kodi
EXPOSE 8080 9090
HEALTHCHECK --interval=5s --timeout=3s --start-period=30s --retries=30 \
  CMD curl -sf -H 'Content-Type: application/json' \
      -d '{"jsonrpc":"2.0","id":1,"method":"JSONRPC.Ping"}' http://localhost:8080/jsonrpc
ENTRYPOINT ["/usr/local/bin/entrypoint.sh"]
