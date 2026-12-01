import { createHash } from 'node:crypto';
import type { Commit, Member, RepoInput, Repository, RepoSettings, TreeEntry, User } from '../shared/contracts';
import { canonicalLanguage, licenseFileContent, mergeRepositoryTopics, normalizeCollege, normalizeLicense, parseUserTopicsInput, repositoryCollege, visibleTopics } from '../shared/repository-catalog';
import { fileResponse, missing, PortalError, type Identity, type ListOptions, type ProjectSnapshot, type RepositoryAdapter } from './domain';
import { assertRepositoryVisibility, creationPolicy } from './repository-policy';

export const DEMO_USERS: Record<string, User> = {
  lin: { id: 1, login: 'lin', name: '林同学' },
  zhou: { id: 2, login: 'zhou', name: '周老师' },
  chen: { id: 3, login: 'chen', name: '陈同学' },
  liu: { id: 4, login: 'liu', name: '刘同学' },
};
interface Fixture { repo: Repository; members: Set<string>; branches: Record<string, string>; files: Record<string, Record<string, Buffer>>; documentVersions?: Commit[] }
const sha = (text: string | Buffer) => createHash('sha1').update(text).digest('hex');
const readme = (name: string, description: string) => `# ${name}\n\n${description}\n\n> 这是珞珈代码平台的本地演示项目，内容为示例，不包含真实教学或科研数据。\n\n## 开始使用\n\n1. 阅读项目说明与贡献约定。\n2. 在本地创建分支并提交修改。\n3. 发起修改审核，与团队共同完善项目。\n\n## 项目结构\n\n- \`src/\`：核心代码\n- \`docs/\`：项目文档\n- \`tests/\`：测试示例\n\n## 贡献\n\n欢迎提出问题、补充文档和分享思路。引用他人的成果时，请保留出处。\n`;
const python = `"""珞珈课堂 · 课程实验示例。"""\nfrom dataclasses import dataclass\n\n\n@dataclass\nclass Observation:\n    station: str\n    temperature: float\n\n\ndef mean_temperature(records: list[Observation]) -> float:\n    """计算观测温度均值；空输入必须明确处理。"""\n    if not records:\n        raise ValueError("至少需要一条观测记录")\n    return sum(item.temperature for item in records) / len(records)\n\n\nif __name__ == "__main__":\n    samples = [Observation("珞珈山", 22.5), Observation("东湖", 21.7)]\n    print(f"平均温度：{mean_temperature(samples):.1f} °C")\n`;
const typescript = `export interface CampusPlace {\n  id: string;\n  name: string;\n  category: 'library' | 'teaching' | 'landscape';\n}\n\nexport const places: CampusPlace[] = [\n  { id: 'old-library', name: '老图书馆', category: 'library' },\n  { id: 'luojia-hill', name: '珞珈山', category: 'landscape' },\n];\n\n/** 按名称查找校园地点，不改变原始列表。 */\nexport function searchPlaces(query: string): CampusPlace[] {\n  const keyword = query.trim().toLocaleLowerCase();\n  return places.filter(place =>\n    place.name.toLocaleLowerCase().includes(keyword),\n  );\n}\n`;
export class DemoAdapter implements RepositoryAdapter {
  private fixtures = new Map<number, Fixture>();
  private memberRoles = new Map<string, Member['permission']>();
  readonly starred = new Map<string, Set<number>>([['lin', new Set([1, 4])], ['zhou', new Set([1, 5])], ['chen', new Set([7])]]);
  constructor() {
    const seeds: Array<[string, string, string, string[], boolean, string[]]> = [
      ['luojia-campus-guide', '把校园的知识与故事，写成每个人都能参与的开源地图。', 'TypeScript', ['lin', 'zhou'], true, ['luojia-college-cs', '校园共创', '数字人文']],
      ['remote-sensing-lab', '面向遥感影像理解的课程实验与可复现研究记录。', 'Python', ['lin', 'zhou'], false, ['luojia-college-rs', '遥感科学', '课程实验']],
      ['my-research-notes', '从问题出发，整理个人研究想法、阅读笔记与实验结果。', 'Markdown', ['lin'], false, ['科研笔记']],
      ['digital-humanities', '用数据整理地方文献，让历史资料成为可以探索的知识。', 'Python', ['zhou', 'chen'], true, ['luojia-college-cs', '数字人文', '文献整理']],
      ['algorithms-classroom', '以清晰的实现与测试，记录数据结构和算法的学习过程。', 'Python', ['lin', 'chen'], true, ['luojia-college-se', '教学资源', '算法']],
      ['east-lake-observation', '从东湖的日常观测开始，学习数据记录、整理与可视化。', 'Python', ['zhou'], true, ['生态观察', '数据可视化']],
      ['open-course-notes', '一份可以共同维护的学习笔记：把理解写下来，让知识流动。', 'Markdown', ['chen', 'lin'], true, ['luojia-college-cyber', '知识分享', '课程笔记']],
      ['smart-library', '探索图书检索与阅读推荐，连接读者、文献和学科。', 'TypeScript', ['zhou', 'chen'], false, ['luojia-college-eis', '信息服务', '课程项目']],
    ];
    seeds.forEach(([name, description, lang, members, campus, topics], index) => {
      const id = index + 1;
      const base = {
        'README.md': Buffer.from(readme(name, description)),
        '.gitignore': Buffer.from('node_modules/\n.venv/\n.env\n__pycache__/\n'),
        'docs/贡献指南.md': Buffer.from('# 贡献指南\n\n请在提交前说明问题、解决方式与验证结果。\n\n尊重每一位贡献者，也尊重数据和文献的来源。\n'),
        'docs/design notes.md': Buffer.from('# Design notes\n\n先定义问题，再选择工具；让协作过程可理解、可追溯。\n'),
        'docs/sample.bin': Buffer.from([0, 1, 2, 3, 255]),
        'src/main.py': Buffer.from(python),
        'src/index.ts': Buffer.from(typescript),
        'src/data/places.json': Buffer.from(JSON.stringify([{ name: '珞珈山', type: 'landscape' }, { name: '老图书馆', type: 'library' }], null, 2)),
        'tests/test_main.py': Buffer.from('from src.main import Observation, mean_temperature\n\ndef test_mean_temperature():\n    assert mean_temperature([Observation("珞珈山", 20), Observation("东湖", 22)]) == 21\n'),
        'package.json': Buffer.from(JSON.stringify({ name, private: true, scripts: { test: 'node --test' } }, null, 2)),
      };
      const mainSha = sha(`${name}:main:1`), developSha = sha(`${name}:develop:2`);
      const finalReport = '社区阅读空间调研报告\n\n我们走访了两家社区图书馆。\n定稿补充了周末开放时段及读者访谈。\n';
      const documentHistory = id === 4 ? {
        sha: sha(`${name}:report:initial`),
        report: '社区阅读空间调研报告\n\n我们走访了两家社区图书馆。\n初稿以开放时间和馆藏分类为主。\n',
      } : undefined;
      if (documentHistory) Object.assign(base, {
        '课程报告.txt': Buffer.from(finalReport),
        '参考资料/访谈提纲.txt': Buffer.from('1. 你通常什么时候来图书馆？\n2. 周末有哪些阅读需求？\n'),
      });
      if (id === 1) Object.assign(base, {
        'site/index.html': Buffer.from('<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>珞珈校园指南</title><style>body{max-width:760px;margin:70px auto;padding:24px;font:18px/1.8 sans-serif;color:#15372d}h1{color:#115740}button{padding:12px;touch-action:manipulation}</style><h1>我的校园作品</h1><p>这是一个静态站点示例。修改 HTML 后发布新版本。</p><p id="resource-status">正在读取网页资源…</p><h2>珞珈三连击</h2><p>按空格键或点按按钮三次过关。</p><button id="hit" type="button">点按得分</button><p id="game-score" aria-live="polite">得分：0 / 3</p><script type="module" src="app.js"></script></html>'),
        'site/app.js': Buffer.from("const data=await fetch(new URL('data.json',import.meta.url)).then(r=>r.json());document.querySelector('#resource-status').textContent=data.message;let score=0;const hit=document.querySelector('#hit');function point(){if(score===3)return;score++;document.querySelector('#game-score').textContent=score===3?'过关！':'得分：'+score+' / 3';}hit.addEventListener('click',point);window.addEventListener('keydown',event=>{if(event.code==='Space'){event.preventDefault();if(!event.repeat)point();}});"),
        'site/data.json': Buffer.from(JSON.stringify({ message: '网页资源已加载：JavaScript 模块与 JSON 请求正常。' })),
      });
      this.fixtures.set(id, {
        repo: { id, owner: 'luojia-lab', name, description, visibility: campus ? 'campus' : 'private', language: lang, createdAt: `2026-10-${25 - index}T08:00:00.000Z`, updatedAt: `2026-10-${25 - index}T08:00:00.000Z`, stars: [28, 16, 0, 42, 35, 19, 24, 7][index], defaultBranch: 'main', htmlUrl: '', topics, permissions: { read: true, write: false, admin: false } },
        members: new Set(members), branches: { main: mainSha, develop: developSha }, files: {
          [mainSha]: base, [developSha]: {
            ...base,
            'README.md': documentHistory ? base['README.md'] : Buffer.from(readme(name, description) + '\n## 开发分支\n\n这里记录下一阶段的尝试。\n'),
            ...(documentHistory ? { '课程报告.txt': Buffer.from(finalReport + '新增建议：把访谈记录与照片按调研日期归档。\n') } : {}),
          },
          ...(documentHistory ? { [documentHistory.sha]: { ...base, '课程报告.txt': Buffer.from(documentHistory.report) } } : {}),
        },
        documentVersions: documentHistory ? [
          { sha: mainSha, message: '报告定稿：补充访谈结果', author: '陈同学', createdAt: '2026-10-22T08:00:00Z' },
          { sha: documentHistory.sha, message: '报告初稿：记录调研范围', author: '周老师', createdAt: '2026-10-20T08:00:00Z' },
        ] : undefined,
      });
    });
  }
  async currentUser(identity: Identity) {
    const user = DEMO_USERS[identity.user.login];
    if (!user) throw missing();
    return { ...user };
  }
  private authorized(identity: Identity, id: number): Fixture {
    const fixture = this.fixtures.get(id);
    if (!fixture || (!fixture.members.has(identity.user.login) && fixture.repo.visibility !== 'campus')) throw missing();
    return fixture;
  }
  async repo(identity: Identity, id: number) {
    const fixture = this.authorized(identity, id);
    const owner = fixture.members.values().next().value === identity.user.login;
    const role = this.memberRoles.get(`${id}:${identity.user.login}`) || 'write';
    const college = repositoryCollege(fixture.repo.topics) ?? undefined;
    return {
      ...fixture.repo,
      ...(college ? { college } : {}),
      permissions: { read: true, write: owner || (fixture.members.has(identity.user.login) && role !== 'read'), admin: owner || (fixture.members.has(identity.user.login) && role === 'admin') },
    };
  }
  async list(identity: Identity, options: ListOptions) {
    const fixtures = [...this.fixtures.values()].filter(f => options.scope === 'campus' ? f.repo.visibility === 'campus' : options.filter === 'starred' ? f.repo.visibility === 'campus' || f.members.has(identity.user.login) : f.members.has(identity.user.login));
    const targetLang = options.language ? (canonicalLanguage(options.language) || options.language.trim()).toLowerCase() : '';
    const targetTopic = options.topic ? options.topic.trim().toLocaleLowerCase() : '';
    const matched = fixtures.filter(f => {
      if (options.filter === 'owned' && f.repo.owner !== identity.user.login) return false;
      if (options.filter === 'starred' && !this.starred.get(identity.user.login)?.has(f.repo.id)) return false;
      if (options.query && !`${f.repo.name} ${f.repo.description} ${visibleTopics(f.repo.topics).join(' ')}`.toLocaleLowerCase().includes(options.query.toLocaleLowerCase())) return false;
      if (targetLang && (canonicalLanguage(f.repo.language) || f.repo.language).toLowerCase() !== targetLang) return false;
      if (options.college && repositoryCollege(f.repo.topics) !== options.college) return false;
      if (targetTopic && !visibleTopics(f.repo.topics).some(t => t.toLocaleLowerCase() === targetTopic)) return false;
      return true;
    });
    matched.sort((a, b) => options.sort === 'stars' ? b.repo.stars - a.repo.stars || a.repo.id - b.repo.id : options.sort === 'alpha' ? a.repo.name.localeCompare(b.repo.name, 'en') : options.sort === 'created' ? (Date.parse(b.repo.createdAt || '') || 0) - (Date.parse(a.repo.createdAt || '') || 0) : Date.parse(b.repo.updatedAt) - Date.parse(a.repo.updatedAt));
    const items = await Promise.all(matched.slice((options.page - 1) * options.limit, options.page * options.limit).map(f => this.repo(identity, f.repo.id)));
    return { items, total: matched.length, page: options.page, pageSize: options.limit };
  }
  setStar(identity: Identity, id: number, desired: boolean): boolean {
    const fixture = this.authorized(identity, id), login = identity.user.login;
    const starred = this.starred.get(login) ?? new Set<number>();
    if (starred.has(id) === desired) return desired;
    if (desired) starred.add(id); else starred.delete(id);
    this.starred.set(login, starred);
    fixture.repo.stars = Math.max(0, fixture.repo.stars + (desired ? 1 : -1));
    return desired;
  }
  async tree(identity: Identity, id: number, ref: string, path: string) {
    const fixture = this.authorized(identity, id), commitSha = fixture.branches[ref] ?? ref;
    const files = fixture.files[commitSha];
    if (!files || (path && !Object.keys(files).some(p => p.startsWith(path + '/')))) throw missing();
    const prefix = path ? path + '/' : '', entries = new Map<string, TreeEntry>();
    for (const [filepath, contents] of Object.entries(files)) {
      if (!filepath.startsWith(prefix)) continue;
      const remainder = filepath.slice(prefix.length), name = remainder.split('/')[0], dir = remainder.includes('/');
      entries.set(name, { name, path: prefix + name, type: dir ? 'dir' : 'file', size: dir ? 0 : contents.byteLength });
    }
    return { commitSha, ref, path, entries: [...entries.values()].sort((a, b) => Number(b.type === 'dir') - Number(a.type === 'dir') || a.name.localeCompare(b.name)), branches: Object.keys(fixture.branches) };
  }
  async file(identity: Identity, id: number, commit: string, path: string) {
    const fixture = this.authorized(identity, id), content = fixture.files[commit]?.[path];
    if (!content) throw missing();
    return fileResponse(path, commit, content, content.byteLength, `/api/portal/v1/repos/${id}/download?commit=${commit}&path=${encodeURIComponent(path)}`);
  }
  async snapshot(identity: Identity, id: number, commit: string): Promise<ProjectSnapshot> {
    const files = this.authorized(identity, id).files[commit];
    if (!files) throw missing();
    const paths = Object.keys(files).sort();
    const entries = new Map<string, TreeEntry>();
    for (const path of paths) {
      const parts = path.split('/');
      for (let i = 1; i < parts.length; i++) { const parent = parts.slice(0, i).join('/'); entries.set(parent, { path: parent, name: parts[i - 1], type: 'dir', size: 0 }); }
      entries.set(path, { path, name: parts.at(-1)!, type: 'file', size: files[path].byteLength });
    }
    return {
      entries: [...entries.values()].slice(0, 1000),
      truncated: entries.size > 1000, complete: entries.size < 1000,
      blobId: path => files[path] && sha(files[path]),
      readFile: (path: string) => this.file(identity, id, commit, path),
      readBytes: (path: string) => this.download(identity, id, commit, path)
    };
  }
  async download(identity: Identity, id: number, commit: string, path: string) {
    const fixture = this.authorized(identity, id), content = fixture.files[commit]?.[path];
    if (!content) throw missing();
    return content;
  }
  async createRepository(identity: Identity, input: RepoInput) {
    input = creationPolicy(input);
    const name = input.name.trim(), description = input.description.trim();
    if (!name || !description) throw new PortalError(400, 'INVALID_COLLABORATION', '请填写项目名称和项目说明。');
    const license = normalizeLicense(input.license);
    if (license === null) throw new PortalError(400, 'INVALID_COLLABORATION', '所选开源许可证不受支持。');
    const college = normalizeCollege(input.college);
    if (college === null) throw new PortalError(400, 'INVALID_COLLABORATION', '所属学院无效。');
    let userTopics: string[] | undefined;
    if (input.topics !== undefined) {
      const parsed = parseUserTopicsInput(input.topics);
      if (parsed.error) throw new PortalError(400, 'INVALID_COLLABORATION', parsed.error);
      userTopics = parsed.topics;
    }
    if ([...this.fixtures.values()].some(f => f.repo.owner === identity.user.login && f.repo.name.toLowerCase() === name.toLowerCase())) throw new PortalError(409, 'DUPLICATE_REPO', '已有同名项目。');
    const id = Math.max(0, ...this.fixtures.keys()) + 1, commit = sha(`${id}:${name}:initial`);
    const topics = mergeRepositoryTopics([], {
      ...(input.scenario !== undefined ? { scenario: input.scenario } : {}),
      ...(license ? { license } : {}),
      ...(college ? { college } : {}),
      ...(userTopics?.length ? { topics: userTopics } : {}),
    });
    const initialFiles: Record<string, Buffer> = {
      'README.md': Buffer.from(readme(name, description)),
      ...(license ? { LICENSE: Buffer.from(licenseFileContent(license, identity.user.name || identity.user.login)) } : {}),
    };
    this.fixtures.set(id, {
      repo: {
        id, name, description, visibility: input.visibility, owner: identity.user.login,
        language: 'Markdown', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
        stars: 0, defaultBranch: 'main', htmlUrl: '', topics,
        ...(license ? { license } : {}),
        ...(college ? { college } : {}),
        permissions: { read: true, write: true, admin: true },
      },
      members: new Set([identity.user.login]),
      branches: { main: commit },
      files: { [commit]: initialFiles },
    });
    return this.repo(identity, id);
  }
  commitPagesFiles(identity: Identity, id: number, branch: string, base: string, files: Array<{ path: string; bytes: Buffer }>) {
    const fixture = this.authorized(identity, id);
    if (fixture.repo.owner !== identity.user.login || fixture.branches[branch] !== base ||
        Object.keys(fixture.files[base]).some(path => path === 'site' || path.startsWith('site/'))) throw new PortalError(409, 'PAGES_PROJECT_CHANGED', '项目已变化，不能继续本次新建发布。');
    const commit = sha(`${base}:agent-pages`);
    fixture.files[commit] = { ...fixture.files[base], ...Object.fromEntries(files.map(file => ['site/' + file.path, file.bytes])) };
    fixture.branches[branch] = commit;
    return commit;
  }
  async settings(identity: Identity, id: number, input: RepoSettings) {
    const fixture = this.authorized(identity, id);
    assertRepositoryVisibility(fixture.repo, input);
    if (!fixture.branches[input.defaultBranch]) throw new PortalError(422, 'INVALID_BRANCH', '默认分支不存在。');
    if ([...this.fixtures.values()].some(f => f.repo.id !== id && f.repo.owner === fixture.repo.owner && f.repo.name.toLowerCase() === input.name.toLowerCase())) throw new PortalError(409, 'DUPLICATE_REPO', '已有同名项目。');
    const college = input.college !== undefined ? normalizeCollege(input.college) : undefined;
    if (college === null) throw new PortalError(400, 'INVALID_COLLABORATION', '所属学院无效。');
    let userTopics: string[] | undefined;
    if (input.topics !== undefined) {
      const parsed = parseUserTopicsInput(input.topics);
      if (parsed.error) throw new PortalError(400, 'INVALID_COLLABORATION', parsed.error);
      userTopics = parsed.topics;
    }
    const nextTopics = (college !== undefined || userTopics !== undefined)
      ? mergeRepositoryTopics(fixture.repo.topics, {
          ...(college !== undefined ? { college } : {}),
          ...(userTopics !== undefined ? { topics: userTopics } : {}),
        })
      : fixture.repo.topics;
    const { college: _c, topics: _t, ...basicSettings } = input;
    Object.assign(fixture.repo, basicSettings, { topics: nextTopics, updatedAt: new Date().toISOString() });
    const resolvedCollege = repositoryCollege(nextTopics);
    if (resolvedCollege) fixture.repo.college = resolvedCollege;
    else delete fixture.repo.college;
    return this.repo(identity, id);
  }
  async members(identity: Identity, id: number): Promise<Member[]> {
    return [...this.authorized(identity, id).members].map((login, index) => ({ user: { ...DEMO_USERS[login] }, permission: index === 0 ? 'admin' : this.memberRoles.get(`${id}:${login}`) || 'write', owner: index === 0 }));
  }
  async setMember(identity: Identity, id: number, login: string, permission: Member['permission'] | null) {
    const fixture = this.authorized(identity, id);
    if (!DEMO_USERS[login]) throw missing();
    if (fixture.members.values().next().value === login) throw new PortalError(409, 'OWNER_IMMUTABLE', '不能修改项目所有者权限。');
    if (permission) { fixture.members.add(login); this.memberRoles.set(`${id}:${login}`, permission); }
    else { fixture.members.delete(login); this.memberRoles.delete(`${id}:${login}`); }
  }
  async branchHeads(identity: Identity, id: number) { return { ...this.authorized(identity, id).branches }; }
  documentHistory(identity: Identity, id: number, commit: string) {
    const fixture = this.authorized(identity, id), history = fixture.documentVersions;
    if (!history) return undefined;
    if (commit === fixture.branches.develop) return [{ sha: commit, message: '报告送审稿：补充资料归档建议', author: '陈同学', createdAt: '2026-10-23T08:00:00Z' }, ...history];
    const start = history.findIndex(entry => entry.sha === commit);
    return start >= 0 ? history.slice(start) : undefined;
  }
  async mergeBranch(identity: Identity, id: number, base: string, head: string) {
    const fixture = this.authorized(identity, id);
    if (!fixture.branches[base] || !fixture.branches[head]) throw missing();
    // Demo fast-forward; immutable snapshots remain available by their IDs.
    fixture.branches[base] = fixture.branches[head];
  }
  // Test-only controls: deliberately not exposed as HTTP mutation routes.
  revokeMember(id: number, login: string) { this.fixtures.get(id)?.members.delete(login); }
  setVisibility(id: number, visibility: Repository['visibility']) { const fixture = this.fixtures.get(id); if (fixture) fixture.repo.visibility = visibility; }
}
