#!/usr/bin/env bash
set -eu

version=$(node -p "require('./data/v6.json').version")
prefix="${RUNNER_TEMP:?}/api-types"
npm install --prefix "$prefix" --ignore-scripts --no-audit --no-fund "antd@$version" @types/react@19 @types/react-dom@19
npm run validate:api -- "$prefix/node_modules/antd"
