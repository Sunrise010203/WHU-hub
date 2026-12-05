export type HelpTopic = { id: string; title: string; body: string; group: string };
const groups: Record<string, string> = {
  'quick-start': '开始使用', access: '开始使用', modes: '开始使用', 'project-discovery': '开始使用',
  'light-upload': '上传与审核', 'professional-upload': '上传与审核', files: '上传与审核',
  'version-history': '上传与审核', 'campus-publication': '上传与审核',
  conflicts: '排查问题', uncertain: '排查问题', 'auto-pr': '排查问题',
  'coding-agent': 'AI 与 VS Code', 'vscode-workbench': 'AI 与 VS Code',
  collaboration: '其他帮助', environments: '其他帮助', feedback: '其他帮助',
};

export function parseHelpTopics(markdown: string): HelpTopic[] {
  return [...markdown.matchAll(/^## (.+) <!-- ([a-z-]+) -->\r?\n([\s\S]*?)(?=^## |$(?![\s\S]))/gm)]
    .map(([, title, id, body]) => ({ id, title, body: body.trim(), group: groups[id] || '其他帮助' }));
}

const searchTerms: Record<string, string> = {
  access: '无法登录 登录失败 没有权限 看不到项目',
  'light-upload': '上传失败 自动PR 上传代码',
  'professional-upload': '新分支 创建PR',
  files: '上传失败 大文件 编码 文件格式',
  'project-discovery': '搜索仓库 建库 收藏 Star 许可证 MIT 排行榜',
  'version-history': '在线编辑 两次提交 Diff Tag Release 找回文件',
  'campus-publication': '首次校内公开 审核员 驳回 重提 发布进度',
  'coding-agent': 'Coding Agent vsix 安装 插件 DeepSeek API Key 流畅模式 Copilot 自动应用 撤销 保留改动 快捷终端 Ctrl+Shift+I #引用 非Git 403',
  'vscode-workbench': '协作工作台 协作雷达 交付预检 代码决策溯源 踩坑库 HTTP 403 连接项目',
  uncertain: '提交失败 超时 结果待核对 网络错误',
  'auto-pr': '自动PR 下一轮 草稿恢复',
};
export function findHelpTopics(topics: HelpTopic[], query: string) {
  const words = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  return topics.filter(topic => words.every(word => `${topic.title} ${topic.body} ${searchTerms[topic.id] || ''}`.toLocaleLowerCase().replace(/\s+/g, '').includes(word.replace(/\s+/g, ''))));
}
