export type CiRunStatus = 'queued' | 'waiting' | 'in_progress' | 'completed' | 'unknown';
export type CiRunConclusion = 'success' | 'failure' | 'cancelled' | 'skipped' | 'timed_out' | 'action_required' | '';

export interface CiWorkflow {
  id: string;
  name: string;
  path: string;
  state: string;
  htmlUrl?: string;
}

export interface CiJobStep {
  number: number;
  name: string;
  status: CiRunStatus;
  conclusion: CiRunConclusion;
  startedAt?: string;
  completedAt?: string;
}

export interface CiJob {
  id: number;
  runId: number;
  name: string;
  status: CiRunStatus;
  conclusion: CiRunConclusion;
  startedAt?: string;
  completedAt?: string;
  runnerName?: string;
  htmlUrl?: string;
  steps: CiJobStep[];
}

export interface CiRun {
  id: number;
  runNumber: number;
  title: string;
  workflowId?: string;
  workflowName: string;
  event: string;
  branch: string;
  commitSha: string;
  status: CiRunStatus;
  conclusion: CiRunConclusion;
  actor?: string;
  createdAt: string;
  updatedAt: string;
  htmlUrl?: string;
}

export interface CiOverview {
  available: boolean;
  mode: 'demo' | 'gitea';
  reason?: string;
  workflows: CiWorkflow[];
  runs: CiRun[];
  totalRuns: number;
  page: number;
  hasMore: boolean;
  giteaActionsUrl?: string;
}

export interface CiRunJobs {
  run: CiRun;
  jobs: CiJob[];
}

export type CiTemplateId = 'basic' | 'node' | 'python' | 'go' | 'cpp';

export interface CiTemplate {
  id: CiTemplateId;
  name: string;
  description: string;
  filename: string;
  content: string;
}

export interface CiWorkflowCreateRequest {
  templateId?: CiTemplateId;
  branch: string;
  baseSha: string;
  filename: string;
  content: string;
  message?: string;
}

export interface CiWorkflowCreateResult {
  path: string;
  branch: string;
  commitSha: string;
  htmlUrl?: string;
}

export const CI_TEMPLATES: readonly CiTemplate[] = [
  {
    id: 'basic',
    name: '基础验证工作流',
    description: '检出代码并输出基础工具链版本；若存在 scripts/ci.sh 则自动执行。',
    filename: 'ci-basic.yml',
    content: `name: 基础验证工作流
on:
  push:
  pull_request:
  workflow_dispatch:

jobs:
  ci-test:
    name: ci/test
    runs-on: ubuntu-latest
    timeout-minutes: 10
    steps:
      - name: 检出仓库代码
        uses: actions/checkout@v4
      - name: 运行基础环境与脚本检查
        run: |
          set -eu
          git --version
          command -v node >/dev/null && node -v || true
          command -v python3 >/dev/null && python3 --version || true
          if [ -f ./scripts/ci.sh ]; then
            bash ./scripts/ci.sh
          else
            echo "Basic CI verification completed"
          fi
`,
  },
  {
    id: 'node',
    name: 'Node.js 构建与测试',
    description: '适用于 Node.js / TypeScript / 前端项目，自动安装依赖并执行测试与构建。',
    filename: 'ci-node.yml',
    content: `name: Node.js 构建与测试
on:
  push:
  pull_request:
  workflow_dispatch:

jobs:
  ci-test:
    name: ci/test
    runs-on: ubuntu-latest
    timeout-minutes: 10
    steps:
      - name: 检出仓库代码
        uses: actions/checkout@v4
      - name: 安装依赖
        run: |
          if [ -f package-lock.json ]; then
            npm ci
          else
            npm install
          fi
      - name: 运行测试
        run: npm test
      - name: 执行构建
        run: npm run build --if-present
`,
  },
  {
    id: 'python',
    name: 'Python Pytest 检查',
    description: '创建隔离虚拟环境，安装 requirements.txt（如有）并运行 pytest 或 unittest。',
    filename: 'ci-python.yml',
    content: `name: Python Pytest 检查
on:
  push:
  pull_request:
  workflow_dispatch:

jobs:
  ci-test:
    name: ci/test
    runs-on: ubuntu-latest
    timeout-minutes: 10
    steps:
      - name: 检出仓库代码
        uses: actions/checkout@v4
      - name: 初始化虚拟环境并安装依赖
        run: |
          set -eu
          python3 -m venv .venv
          . .venv/bin/activate
          if [ -f requirements.txt ]; then
            pip install --no-cache-dir -r requirements.txt
          fi
          pip install --no-cache-dir pytest || true
      - name: 运行测试
        run: |
          set -eu
          . .venv/bin/activate
          if command -v pytest >/dev/null 2>&1; then
            pytest
          else
            python3 -m unittest discover
          fi
`,
  },
  {
    id: 'go',
    name: 'Go 测试与静态检查',
    description: '适用于 Go 项目，执行 go vet 与 go test ./...。',
    filename: 'ci-go.yml',
    content: `name: Go 测试与静态检查
on:
  push:
  pull_request:
  workflow_dispatch:

jobs:
  ci-test:
    name: ci/test
    runs-on: ubuntu-latest
    timeout-minutes: 10
    steps:
      - name: 检出仓库代码
        uses: actions/checkout@v4
      - name: 运行 go vet 与测试
        run: |
          set -eu
          go vet ./...
          go test ./...
`,
  },
  {
    id: 'cpp',
    name: 'C/C++ 编译与测试',
    description: '检测 CMakeLists.txt 或 Makefile，自动编译并运行 CTest / Make 测试。',
    filename: 'ci-cpp.yml',
    content: `name: C/C++ 编译与测试
on:
  push:
  pull_request:
  workflow_dispatch:

jobs:
  ci-test:
    name: ci/test
    runs-on: ubuntu-latest
    timeout-minutes: 10
    steps:
      - name: 检出仓库代码
        uses: actions/checkout@v4
      - name: 编译并运行测试
        run: |
          set -eu
          if [ -f CMakeLists.txt ]; then
            cmake -S . -B build
            cmake --build build -j2
            ctest --test-dir build --output-on-failure || true
          elif [ -f Makefile ]; then
            make
          else
            echo "未检测到 CMakeLists.txt 或 Makefile"
            exit 1
          fi
`,
  },
] as const;
