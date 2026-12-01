#!/usr/bin/env bash
# This file is part of midnightntwrk/midnight-did.
# SPDX-License-Identifier: Apache-2.0

set -euo pipefail

oras_version="${ORAS_VERSION:-1.2.3}"
asset_name="oras_${oras_version}_linux_amd64.tar.gz"
download_root="https://github.com/oras-project/oras/releases/download/v${oras_version}"
work_dir="$(mktemp -d)"

cleanup() {
  rm -rf "${work_dir}"
}
trap cleanup EXIT

download() {
  # GitHub release assets can temporarily return HTTP 618, which curl's
  # default retry policy does not cover.
  curl --fail --silent --show-error --location \
    --connect-timeout 15 --max-time 90 \
    --retry 4 --retry-all-errors --retry-max-time 300 \
    "${download_root}/$1" --output "${work_dir}/$2"
}

download "${asset_name}" "${asset_name}"
download "oras_${oras_version}_checksums.txt" checksums.txt

(
  cd "${work_dir}"
  grep " ${asset_name}$" checksums.txt | sha256sum --check -
)

tar -xzf "${work_dir}/${asset_name}" -C "${work_dir}" oras
sudo install -m 0755 "${work_dir}/oras" /usr/local/bin/oras
oras version
