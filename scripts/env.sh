#!/usr/bin/env bash

env_file_value() {
  local key="$1"
  local default_value="${2:-}"
  local env_file="${3:-.env}"
  local line
  if [[ ! -f "${env_file}" ]]; then
    printf '%s\n' "${default_value}"
    return
  fi
  line="$(grep -E "^${key}=" "${env_file}" | tail -n 1 || true)"
  if [[ -z "${line}" ]]; then
    printf '%s\n' "${default_value}"
    return
  fi
  printf '%s\n' "${line#*=}"
}
