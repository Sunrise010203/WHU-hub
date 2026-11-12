import { Link } from 'react-router-dom';
import { ArrowLeft, BookOpen, Code2, LibraryBig } from 'lucide-react';
import { ENVIRONMENT_HELP, TRIAL_DATA_RULE } from './environment';

export const trialCapabilities = [
  { to: '/teaching', text: '课程作业', icon: BookOpen, purpose: '教师发布课程任务，学生提交指定代码版本，教师查看快照并反馈。', limit: '本测试站未接入真实课程、学生提交和教师批阅。' },
  { to: '/challenges', text: '揭榜挂帅', icon: Code2, purpose: '发布校园项目需求，认领任务，提交成果并由发起人验收。', limit: '本测试站未接入真实任务发布、认领和成果验收。' },
  { to: '/sites', text: '静态网站', icon: LibraryBig, purpose: '从仓库指定版本构建静态站点，查看发布记录并管理访问。', limit: '本测试站不运行构建，也不发布网站或生成可访问的站点地址。' },
];
export default function TrialCapabilities({ path }: { path: string }) {
  const item = trialCapabilities.find(item => path.startsWith(item.to))!;
  return <section className="capability-explanation" aria-labelledby="capability-title"><span className="capability-status">本测试站未开放</span><h1 id="capability-title">{item.text}</h1><p className="capability-purpose">{item.purpose}</p><div className="capability-limit"><h2>当前可用范围</h2><p>{item.limit}</p><p>请在接入真实服务的协作环境中验收此功能。这里不提供模拟提交或成功回执。</p></div><p>你可以继续测试项目浏览、布局调整、示例项目创建和问题讨论。</p><div className="capability-actions"><Link className="button primary" to="/projects"><ArrowLeft size={15} />返回我的项目</Link><Link className="text-link" to={ENVIRONMENT_HELP}>测试环境说明</Link></div><small>{TRIAL_DATA_RULE}</small></section>;
}
