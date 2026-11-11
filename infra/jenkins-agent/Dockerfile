FROM jenkins/ssh-agent:debian-jdk21

USER root

RUN apt-get update && \
    apt-get install -y --no-install-recommends \
        git python3 curl ca-certificates docker-cli \
    && rm -rf /var/lib/apt/lists/*

RUN usermod -aG root jenkins