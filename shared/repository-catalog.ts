import type { RepositoryScenario } from './contracts';

export const REPOSITORY_LICENSES = [
  { value: '', label: '暂不选择（无开源许可证）' },
  { value: 'MIT', label: 'MIT License' },
  { value: 'Apache-2.0', label: 'Apache License 2.0' },
  { value: 'GPL-3.0-only', label: 'GNU GPLv3 (GPL-3.0-only)' },
  { value: 'BSD-3-Clause', label: 'BSD 3-Clause' },
  { value: 'MulanPSL-2.0', label: '木兰宽松许可证 v2 (MulanPSL-2.0)' },
] as const;

export type RepositoryLicense = Exclude<(typeof REPOSITORY_LICENSES)[number]['value'], ''>;

const licenseValues = new Set<string>(REPOSITORY_LICENSES.map(item => item.value).filter(Boolean));

export function normalizeLicense(raw: unknown): RepositoryLicense | '' | null {
  if (raw === undefined || raw === null) return '';
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (trimmed === 'GPL-3.0') return 'GPL-3.0-only';
  return licenseValues.has(trimmed) ? (trimmed as RepositoryLicense) : null;
}

export function giteaLicenseTemplate(license: RepositoryLicense): string {
  return license;
}

export function licenseLabel(license?: string | null): string {
  if (!license) return '';
  const normalized = normalizeLicense(license);
  if (normalized) return REPOSITORY_LICENSES.find(item => item.value === normalized)?.label || normalized;
  return license;
}

export function licenseFileContent(license: RepositoryLicense, holder: string, year = new Date().getUTCFullYear()): string {
  const owner = holder.trim() || 'WHU-hub Contributor';
  switch (license) {
    case 'MIT':
      return `MIT License\n\nCopyright (c) ${year} ${owner}\n\nPermission is hereby granted, free of charge, to any person obtaining a copy\nof this software and associated documentation files (the "Software"), to deal\nin the Software without restriction, including without limitation the rights\nto use, copy, modify, merge, publish, distribute, sublicense, and/or sell\ncopies of the Software, and to permit persons to whom the Software is\nfurnished to do so, subject to the following conditions:\n\nThe above copyright notice and this permission notice shall be included in all\ncopies or substantial portions of the Software.\n\nTHE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR\nIMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,\nFITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE\nAUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER\nLIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,\nOUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE\nSOFTWARE.\n`;
    case 'Apache-2.0':
      return `Apache License\nVersion 2.0, January 2004\nhttps://www.apache.org/licenses/\n\nCopyright ${year} ${owner}\n\nLicensed under the Apache License, Version 2.0 (the "License");\nyou may not use this file except in compliance with the License.\nYou may obtain a copy of the License at\n\n    https://www.apache.org/licenses/LICENSE-2.0\n\nUnless required by applicable law or agreed to in writing, software\ndistributed under the License is distributed on an "AS IS" BASIS,\nWITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.\nSee the License for the specific language governing permissions and\nlimitations under the License.\n`;
    case 'GPL-3.0-only':
      return `GNU GENERAL PUBLIC LICENSE\nVersion 3, 29 June 2007\n\nCopyright (C) ${year} ${owner}\n\nThis program is free software: you can redistribute it and/or modify\nit under the terms of the GNU General Public License as published by\nthe Free Software Foundation, version 3 of the License.\n\nThis program is distributed in the hope that it will be useful,\nbut WITHOUT ANY WARRANTY; without even the implied warranty of\nMERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the\nGNU General Public License for more details.\n`;
    case 'BSD-3-Clause':
      return `BSD 3-Clause License\n\nCopyright (c) ${year}, ${owner}\n\nRedistribution and use in source and binary forms, with or without\nmodification, are permitted provided that the following conditions are met:\n\n1. Redistributions of source code must retain the above copyright notice, this\n   list of conditions and the following disclaimer.\n2. Redistributions in binary form must reproduce the above copyright notice,\n   this list of conditions and the following disclaimer in the documentation\n   and/or other materials provided with the distribution.\n3. Neither the name of the copyright holder nor the names of its contributors\n   may be used to endorse or promote products derived from this software\n   without specific prior written permission.\n\nTHIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS"\nAND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE\nIMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE\nDISCLAIMED.\n`;
    case 'MulanPSL-2.0':
      return `Mulan Permissive Software License，Version 2 (MulanPSL-2.0)\n\nCopyright (c) ${year} ${owner}\nThis project is licensed under MulanPSL-2.0.\nYou can use this software according to the terms and conditions of the MulanPSL-2.0.\nYou may obtain a copy of MulanPSL-2.0 at:\n         https://license.coscl.org.cn/MulanPSL2\nTHIS SOFTWARE IS PROVIDED ON AN "AS IS" BASIS, WITHOUT WARRANTIES OF ANY KIND,\nEITHER EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO NON-INFRINGEMENT,\nMERCHANTABILITY OR FIT FOR A PARTICULAR PURPOSE.\nSee the MulanPSL-2.0 for more details.\n`;
  }
}

export const REPOSITORY_COLLEGES = [
  { value: '', label: '暂不选择 / 未指定学院' },
  { value: 'cs', label: '计算机学院' },
  { value: 'cyber', label: '网络空间安全学院' },
  { value: 'se', label: '软件工程系' },
  { value: 'rs', label: '测绘遥感学院' },
  { value: 'eis', label: '电子信息学院' },
  { value: 'other', label: '其他院系' },
] as const;

export type RepositoryCollege = Exclude<(typeof REPOSITORY_COLLEGES)[number]['value'], ''>;

const collegeValues = new Set<string>(REPOSITORY_COLLEGES.map(item => item.value).filter(Boolean));

export function normalizeCollege(raw: unknown): RepositoryCollege | '' | null {
  if (raw === undefined || raw === null) return '';
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed) return '';
  return collegeValues.has(trimmed) ? (trimmed as RepositoryCollege) : null;
}

export function collegeLabel(college?: string | null): string {
  if (!college) return '';
  const normalized = normalizeCollege(college);
  if (normalized) return REPOSITORY_COLLEGES.find(item => item.value === normalized)?.label || normalized;
  return '';
}

export const REPOSITORY_LANGUAGES = [
  'Python',
  'Java',
  'C++',
  'C',
  'JavaScript',
  'TypeScript',
  'Go',
  'Rust',
  'Markdown',
  'HTML',
] as const;

const languageAliases: Record<string, string> = {
  py: 'Python',
  python: 'Python',
  java: 'Java',
  cpp: 'C++',
  'c++': 'C++',
  c: 'C',
  js: 'JavaScript',
  javascript: 'JavaScript',
  ts: 'TypeScript',
  typescript: 'TypeScript',
  go: 'Go',
  golang: 'Go',
  rs: 'Rust',
  rust: 'Rust',
  md: 'Markdown',
  markdown: 'Markdown',
  html: 'HTML',
};

export function canonicalLanguage(raw?: string | null): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed || trimmed.toLowerCase() === 'text') return '';
  return languageAliases[trimmed.toLowerCase()] ?? trimmed;
}

const SCENARIO_TOPIC_PREFIX = 'luojia-scenario-';
const COLLEGE_TOPIC_PREFIX = 'luojia-college-';
const LICENSE_TOPIC_PREFIX = 'luojia-license-';

export const collegeTopic = (college: RepositoryCollege): string => `${COLLEGE_TOPIC_PREFIX}${college}`;

export function repositoryCollege(topics: readonly string[]): RepositoryCollege | null {
  if (!Array.isArray(topics)) return null;
  for (const topic of topics) {
    if (typeof topic !== 'string' || !topic.startsWith(COLLEGE_TOPIC_PREFIX)) continue;
    const candidate = normalizeCollege(topic.slice(COLLEGE_TOPIC_PREFIX.length));
    if (candidate) return candidate;
  }
  return null;
}

export const licenseTopic = (license: RepositoryLicense): string =>
  `${LICENSE_TOPIC_PREFIX}${license.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;

const licenseTopicEntries = REPOSITORY_LICENSES
  .filter(item => item.value !== '')
  .map(item => [licenseTopic(item.value), item.value] as const);

export function repositoryLicenseFromTopics(topics: readonly string[]): RepositoryLicense | null {
  if (!Array.isArray(topics)) return null;
  for (const topic of topics) {
    if (typeof topic !== 'string' || !topic.startsWith(LICENSE_TOPIC_PREFIX)) continue;
    const match = licenseTopicEntries.find(([marker]) => marker === topic.toLowerCase());
    if (match) return match[1];
  }
  return null;
}

export function isInternalTopic(topic: string): boolean {
  return (
    topic.startsWith(SCENARIO_TOPIC_PREFIX) ||
    topic.startsWith(COLLEGE_TOPIC_PREFIX) ||
    topic.startsWith(LICENSE_TOPIC_PREFIX)
  );
}

export function visibleTopics(topics: readonly string[]): string[] {
  if (!Array.isArray(topics)) return [];
  return topics.filter(topic => typeof topic === 'string' && topic.trim() && !isInternalTopic(topic));
}

const TOPIC_PATTERN = /^[a-z0-9][a-z0-9-]{0,34}$/;

export function parseUserTopicsInput(raw: string | readonly string[]): { topics: string[]; error: string } {
  const parts = typeof raw === 'string' ? raw.split(/[,，、\s]+/) : raw;
  const topics: string[] = [];
  const seen = new Set<string>();
  for (const item of parts) {
    if (typeof item !== 'string') return { topics: [], error: '主题标签格式无效。' };
    const normalized = item.trim().toLowerCase();
    if (!normalized) continue;
    if (normalized.startsWith('luojia-')) {
      return { topics: [], error: '主题标签不能使用系统保留前缀 luojia-。' };
    }
    if (!TOPIC_PATTERN.test(normalized)) {
      return {
        topics: [],
        error: '主题标签仅支持小写字母、数字和短横线（1–35 字符，以字母或数字开头），多个标签用逗号或空格分隔。',
      };
    }
    if (!seen.has(normalized)) {
      seen.add(normalized);
      topics.push(normalized);
    }
  }
  if (topics.length > 10) {
    return { topics: [], error: '最多添加 10 个主题标签。' };
  }
  return { topics, error: '' };
}

export function mergeRepositoryTopics(
  existing: readonly string[],
  update: {
    scenario?: RepositoryScenario;
    license?: RepositoryLicense | '';
    college?: RepositoryCollege | '';
    topics?: readonly string[];
  },
): string[] {
  const list = Array.isArray(existing) ? existing.filter(t => typeof t === 'string' && t.trim()) : [];
  const preservedScenario = list.filter(t => t.startsWith(SCENARIO_TOPIC_PREFIX));
  const preservedCollege = list.filter(t => t.startsWith(COLLEGE_TOPIC_PREFIX));
  const preservedLicense = list.filter(t => t.startsWith(LICENSE_TOPIC_PREFIX));
  const preservedUser = list.filter(t => !isInternalTopic(t));

  const nextScenario = update.scenario !== undefined ? [`${SCENARIO_TOPIC_PREFIX}${update.scenario}`] : preservedScenario;
  const nextCollege = update.college !== undefined ? (update.college ? [collegeTopic(update.college)] : []) : preservedCollege;
  const nextLicense = update.license !== undefined ? (update.license ? [licenseTopic(update.license)] : []) : preservedLicense;
  const nextUser = update.topics !== undefined ? [...update.topics] : preservedUser;

  const result: string[] = [];
  const seen = new Set<string>();
  for (const topic of [...nextScenario, ...nextCollege, ...nextLicense, ...nextUser]) {
    const clean = topic.trim();
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    result.push(clean);
  }
  return result;
}
