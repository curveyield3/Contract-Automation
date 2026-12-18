# Standalone, source-blind Phase 0 toolchain: constructed BEFORE accepting source ZIP.
# Runtime is --network none, read-only, capability-free and receives no credentials.
FROM node:22-bookworm-slim AS phase0-scanner-tools
RUN apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends \
    bash ca-certificates git unzip python3 python3-dev python3-pip python3-venv build-essential \
    && rm -rf /var/lib/apt/lists/*
RUN python3 -m venv /opt/slither && /opt/slither/bin/pip install --no-cache-dir 'slither-analyzer==0.11.6'
RUN python3 -m venv /opt/wake && /opt/wake/bin/pip install --no-cache-dir 'eth-wake==4.21.0'
RUN python3 -m venv /opt/mythril && /opt/mythril/bin/pip install --no-cache-dir 'mythril==0.24.8' 'zope.interface==6.4.post2' 'zope.deferredimport==5.0' 'zope.proxy==5.2'
# Pinned defensive source scanner and immutable trusted rules, built before any source ZIP enters the image.
RUN python3 -m venv /opt/semgrep && /opt/semgrep/bin/pip install --no-cache-dir 'semgrep==1.187.0'
RUN git init /opt/semgrep-rules && \
    git -C /opt/semgrep-rules fetch --depth 1 https://github.com/Decurity/semgrep-smart-contracts.git 2e878a89ac7bba1f8435e8a68e3ecb7700096cd5 && \
    git -C /opt/semgrep-rules checkout --detach FETCH_HEAD && \
    test "$(git -C /opt/semgrep-rules rev-parse HEAD)" = "2e878a89ac7bba1f8435e8a68e3ecb7700096cd5" && \
    test -d /opt/semgrep-rules/solidity/security && rm -rf /opt/semgrep-rules/.git
ENV PATH="/usr/local/bin:/opt/slither/bin:/opt/wake/bin:/opt/mythril/bin:/opt/semgrep/bin:/opt/preflight/node_modules/.bin:/opt/preflight/node_modules/@foundry-rs/forge:${PATH}" \
    CI="true" NODE_ENV="test" HOME="/opt/preflight"
WORKDIR /opt/preflight
COPY security-intelligence-phase0/package.json security-intelligence-phase0/package-lock.json ./
COPY security-intelligence-phase0/packages/runner/package.json ./packages/runner/package.json
COPY security-intelligence-phase0/packages/protocol/package.json ./packages/protocol/package.json
RUN npm ci --force --no-audit --no-fund
RUN test -f node_modules/@foundry-rs/forge/bin.mjs && \
    test -f node_modules/@foundry-rs/cast/bin.mjs && \
    chmod +x node_modules/@foundry-rs/forge/bin.mjs node_modules/@foundry-rs/cast/bin.mjs && \
    ln -s /opt/preflight/node_modules/@foundry-rs/forge/bin.mjs /usr/local/bin/forge && \
    ln -s /opt/preflight/node_modules/@foundry-rs/cast/bin.mjs /usr/local/bin/cast
# Solver for the native Solidity compiler. Pinned manylinux x86-64 wheel, source-blind and offline at scan time.
RUN printf '%s\n' 'z3-solver==4.12.2.0 --hash=sha256:03921d3021cb6e5dbeaeb94634132a5fbf5403748aa21774efac4047e633af1e' > /tmp/phase0-z3.txt && \
    python3 -m venv /opt/phase0-solvers && \
    /opt/phase0-solvers/bin/pip install --require-hashes --only-binary=:all: --no-deps --no-cache-dir \
      --target /opt/phase0-solvers -r /tmp/phase0-z3.txt && \
    test -s /opt/phase0-solvers/z3/lib/libz3.so.4.12 && rm /tmp/phase0-z3.txt
# Independent compiler advisories, lint and upgrade compatibility tooling.
RUN mkdir -p /opt/phase0-maintenance && \
    npm install --prefix /opt/phase0-maintenance --ignore-scripts --no-audit --no-fund --save-exact \
      solhint@6.2.5 @openzeppelin/upgrades-core@1.46.0 && \
    git init /tmp/solidity-bug-catalogue && \
    git -C /tmp/solidity-bug-catalogue fetch --depth 1 https://github.com/argotorg/solidity.git refs/tags/v0.8.39 && \
    git -C /tmp/solidity-bug-catalogue show FETCH_HEAD:docs/bugs_by_version.json > /opt/phase0-maintenance/bugs_by_version.json && \
    git -C /tmp/solidity-bug-catalogue show FETCH_HEAD:docs/bugs.json > /opt/phase0-maintenance/bugs.json && \
    test "$(git hash-object /opt/phase0-maintenance/bugs_by_version.json)" = 3a7dde80e399c9c78da077b751b229e982b6d777 && \
    test "$(git hash-object /opt/phase0-maintenance/bugs.json)" = c679b4b13e16084184079939ef31f8da597319cb && \
    git -C /tmp/solidity-bug-catalogue rev-parse FETCH_HEAD > /opt/phase0-maintenance/solidity-database-revision.txt && \
    rm -rf /tmp/solidity-bug-catalogue && \
    test -s /opt/phase0-maintenance/bugs_by_version.json && \
    test -x /opt/phase0-maintenance/node_modules/.bin/solhint
# Source-independent analysis and maintenance tool layers end here.
# Only this target is exported to persistent GitHub cache; no per-source plan
# or authenticated ZIP ever enters the reusable cache.
FROM phase0-scanner-tools
# The archive admission job extracts a bounded, non-executable toolchain plan.
# The plan, never the actual source ZIP, enters this trusted build job.
COPY .preflight-plan/ ./toolchain-plan/
COPY security-intelligence-phase0/scripts/ ./scripts/
RUN node ./scripts/install-source-toolchain-v1.mjs \
    /opt/preflight/toolchain-plan /opt/preflight/prepared-packages
RUN if [ -d /opt/preflight/.svm ]; then chmod -R a+rX /opt/preflight/.svm; fi && \
    if [ -d /opt/preflight/vyper-envs ]; then chmod -R a+rX /opt/preflight/vyper-envs; fi
RUN cp scripts/preflight-vyper-wrapper-v1.sh /usr/local/bin/vyper && chmod 755 /usr/local/bin/vyper
COPY security-intelligence-phase0/packages/ ./packages/
COPY security-intelligence-phase0/protocol/taxonomy/ ./protocol/taxonomy/
# Only trusted cloned tooling is embedded. The user ZIP enters a separate
# read-only bind mount after this image has been completely built.
