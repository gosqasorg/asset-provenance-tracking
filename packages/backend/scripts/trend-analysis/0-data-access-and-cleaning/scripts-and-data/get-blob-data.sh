#!/usr/bin/env bash


{ printf 'export default '; curl http://localhost:7071/api/getBlobCreationTimestamps; } > creation_timestamps.js
