# Student sandbox for skill-distill trials (T16). Built once, with network; trials run with no network but Refract.
FROM ghcr.io/astral-sh/uv:python3.13-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends git ca-certificates curl \
 && rm -rf /var/lib/apt/lists/* \
 && useradd -m -u 1000 student
USER student
# Native installer, pinned to the host version. Source: https://docs.claude.com/en/docs/claude-code/setup
RUN curl -fsSL https://claude.ai/install.sh | bash -s 2.1.346 \
 && rm -rf /home/student/.cache
ENV PATH=/home/student/.local/bin:$PATH DISABLE_AUTOUPDATER=1 CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1
# The image keeps the binary outside $HOME so a tmpfs home at run time does not hide it.
USER root
RUN cp -L /home/student/.local/bin/claude /usr/local/bin/claude && rm -rf /home/student/.local
# PyYAML 6.0.4, pure Python (no C extension), from the host's uv cache; uv stand-in at the path the skills use.
COPY yaml /usr/local/lib/python3.13/site-packages/yaml
COPY uv-shim.sh /opt/homebrew/bin/uv
RUN chmod 755 /opt/homebrew/bin/uv && python3 -c 'import yaml; print(yaml.__version__)'
USER student
WORKDIR /work
