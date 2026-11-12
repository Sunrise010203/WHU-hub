import fs from 'node:fs';
import { TEST_TASKS } from '../src/testing-content';
// This import is deliberately avoided: environment.ts reads the browser build flag.
const version = fs.readFileSync('src/environment.ts','utf8').match(/TRIAL_VERSION = '([^']+)'/)![1];
const rule = fs.readFileSync('src/environment.ts','utf8').match(/TRIAL_DATA_RULE = '([^']+)'/)![1];
const sheet = `# 珞珈代码体验测试任务单\n\n预计用时：15 分钟。测试版本：${version}。\n\n请按自己的理解操作，遇到困难可以停下来记录，不需要硬把任务做完。\n\n${rule} 同一浏览器内切换身份仍使用同一份样例数据，权限随身份变化。\n\n[查看数据与功能说明](/help?topic=environments)。本轮不创建真实 Git 提交，不调用真实模型；请只填写虚构内容。\n\n${TEST_TASKS.map((task,i)=>`## ${i+1}. ${task.title}\n\n${task.time}。${task.action}\n\n留意：${task.observe}`).join('\n\n')}\n\n每项记录：独立完成／得到提示后完成／尝试但未完成／没有尝试。完成后点击测试站顶部“提交反馈”。\n`;
const feedback = `# 珞珈代码体验反馈表\n\n版本：${version}。无需姓名和联系方式，请勿包含账号密码、真实源码或个人信息。\n\n${rule}\n\n设备与浏览器：__________　测试日期：__________\n\n## 任务结果\n\n每项填写：独立完成／得到提示后完成／尝试但未完成／没有尝试。\n\n| 任务 | 结果 | 卡点或提示 |\n| --- | --- | --- |\n${TEST_TASKS.map(task=>`| ${task.title} | | |`).join('\n')}\n\n## 评分\n\n1 分最低，5 分最高。\n\n| 项目 | 评分 |\n| --- | --- |\n| 操作容易理解 | / 5 |\n| 整体视觉舒服 | / 5 |\n| 文字与重点清楚 | / 5 |\n| 能确定操作结果 | / 5 |\n\n## 功能问题\n\n页面和复现步骤：\n\n原本期待什么：\n\n实际发生什么：\n\n## 美学建议\n\n请指出具体页面与区域：\n\n## 最希望优先改进的一处\n\n\n反馈提交后单独保存在测试服务端，用于本项目改进；不属于七天样例项目快照。填写和分享前请确认不含敏感信息。\n`;
fs.writeFileSync('public/testing-task-sheet.md',sheet); fs.writeFileSync('public/feedback-template.md',feedback);
