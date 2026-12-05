import source from '../docs/help.md?raw';

import { findHelpTopics, parseHelpTopics } from '../shared/help-topics';
export type { HelpTopic } from '../shared/help-topics';

// Markdown is the maintained source for both the local manual and the web help.
export const helpTopics = parseHelpTopics(source);
export const helpGroups = [...new Set(helpTopics.map(topic => topic.group))];
export const helpVersion = '0.2.0 · 2026-12-02';
export const searchHelp = (query: string) => findHelpTopics(helpTopics, query);
