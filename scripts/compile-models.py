#!/usr/bin/env python3
"""Compile a unified model catalog from models-snapshot.json."""
import json
from collections import defaultdict

with open('/Users/nickaisbitt/Projects/FLEET HUB/models-snapshot.json') as f:
  d = json.load(f)

model_info = defaultdict(lambda: {'sources': []})
for src in d['sources']:
  for model in src['models']:

