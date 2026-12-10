# 资源拆包站

登记模块拆包记录，核对分片前后的加载体积与下载耗时变化。

界面使用 Vue 3 + Vite + TypeScript。业务数据由
`frontend/src/data/` 下的本地数据层提供：首次打开用示例数据播种，之后的登记、筛选与状态流转
结果都持久化在浏览器 `localStorage` 里，刷新或重开浏览器都还在。dev server 已关掉自动打开页面，
启动后按终端打印的地址手工打开。

## 目录结构

```text
.
├── frontend/                 Vue 3 + Vite + TypeScript 前端（唯一运行单元）
│   ├── src/views/WorkbenchView.vue|tsx  全部模块共享工作台
│   ├── src/domain/           每个模块独立数据计算与状态逻辑
│   ├── src/api/local-service.ts   本地数据服务：列表、筛选、动作流转、导出
│   ├── src/data/             模块元数据 / 示例数据 / localStorage 持久化
│   └── vite.config.ts        dev server 配置（open: false，无 /api 代理）
├── .gitignore
└── docker-compose.yml
```

## 启动

```bash
cd frontend
npm ci
npm run dev
```

前端默认监听 `http://127.0.0.1:5173/`，dev server 不会自动打开浏览器，需要自己访问。

生产构建：

```bash
cd frontend
npm run build
```

## 业务模块

| 模块 | 目录 | 业务对象 | 主要字段 |
| --- | --- | --- | --- |
| 模块登记 | `module` | 模块登记 | 模块路径、导出符号、依赖数量 |
| 拆分策略 | `split` | 拆分策略 | 策略名称、分割依据、产出数量 |
| 导入图谱 | `imports` | 导入图谱 | 源模块、目标模块、导入方式 |
| 公共抽离 | `shared` | 公共抽离 | 抽离模块、复用次数、抽离体积 |
| 供应商库 | `vendor` | 供应商库 | 库名、版号、按需状态 |
| 入口清单 | `entry` | 入口清单 | 入口路径、挂载路由、首次加载 |
| 动态导入 | `dynamic` | 动态导入 | 目标模块、导入条件、触发方式 |
| 体积统计 | `size` | 体积统计 | 分片编号、压缩前、压缩后 |
| 死码检测 | `dead` | 死码检测 | 文件路径、函数名、引用链 |
| 循环依赖 | `cycled` | 循环依赖 | 起始模块、循环路径、依赖长度 |
| CSS抽离 | `extract` | CSS抽离 | 样式文件、提取规则、生成路径 |
| 文件名哈希 | `hashes` | 文件名哈希 | 原始路径、哈希算法、指纹字符 |
| 运行时块 | `runtime` | 运行时块 | 块标识、包含清单、更新标记 |
| 异步分块 | `async_chunk` | 异步分块 | 分块名称、触发路由、预加载标记 |
| 源码映射 | `sourcemap` | 源码映射 | 源映射文件、映射类型、覆盖模块 |
| 拆包报告 | `report2` | 拆包报告 | 报告标题、分析版本、改善建议 |
| 版本对比 | `compare2` | 版本对比 | 基准版本、对比版本、体积差异 |
| 压缩实验 | `brotli` | 压缩实验 | 算法名称、原体积、压缩体积 |

## 约定

- 所有模块共享 `frontend/src/views/WorkbenchView.vue|tsx`，读写统一走
  `frontend/src/api/local-service.ts`。
- 字段、状态、动作与流转目标集中在 `frontend/src/data/modules.ts`；示例数据在
  `frontend/src/data/seed.ts`。
- 状态流转由 `local-service.ts` 统一落盘，模块级字段校验和动作规则在
  `frontend/src/domain/<模块>.ts`，共享页面不写业务判断。
- 想回到初始数据：清掉浏览器里 `chunk-station:entries` 这一项，或调用 `resetModule(模块)`。

## 尺寸核对、生产实测与版本订正（size / brotli / compare2）

体积统计的「记录统计」与压缩实验的「确认压缩」共用 `src/domain/size-check.ts`
这一份尺寸校验：`512KB`、`1.2KB`、`2.5MB`、纯数字（按 KB）等合法写法口径不变；
`1.2.3KB` 这类多小数点无效小数会在两个入口同时被拒绝新增（旧实现会被
`parseFloat` 截成 `1.2` 静默入账）。历史行里已经落库的原始文本不改写，
在两个页面的「原人工登记读数」卡片中以红色无效标记原样保留，并附注旧宽松口径
曾计入的数值，便于回查。

三个页面在通用工作台之外各有一块协作面板，工作流状态（订正单、实测样本）保存在
`chunk-station:entries` 同一个 localStorage blob 的 `__sizeCheckWorkflow__` 桶里：

- **体积统计 `/size`**：查看两个模块的原人工登记与实测字节；对一笔旧对比采用过的
  误录发起「按原发布申请补正」（订正单 `CORR-xxxx`，始终先保留原人工记录），
  可「重新打开同一份已交付旧对比」，或经待办跳到版本对比继续提交；同一来源+原读数
  重复申请会被拦截并引导复用原待办。
- **压缩实验 `/brotli`**：对同一生产脚本真实发起 gzip 与未压缩两笔响应采样
  （`src/domain/probe.ts`），两张卡片单列「实际收到的响应体字节」
  （优先 `Content-Length`，并用 Resource Timing / `arrayBuffer` 交叉核对）。
  默认地址 `/desk.js?ce=gzip` 与 `/desk.js?ce=identity` 由 `vite.config.ts`
  内的编码中间件在 `dev` 与 `preview` 下提供（仓库自带的 `desk.js` 即被测量脚本，
  实测 210 字节 / gzip 164 字节）；也可在面板里改成任意生产服务器地址。
  另附零依赖独立服务器：`npm run probe:server -- [root] [port]`（默认 8123，带 CORS）。
  样本流转为 已收齐 → 复查人「领取」→ 提交审核 → 审核采用；可两笔一起领取。
- **版本对比 `/compare2`**：重新打开任意已交付旧对比查看不可变史料；对订正单执行
  「按原订正再次提交（原人工记录）」或「采用生产实测提交」。实测路径要求 gzip 与
  未压缩两笔都已审核采用，缺一即拒绝公开为实测结果（实测差异按字节写入，如 `-46B`，
  并在新对比行上保存 `measuredGzipBytes/measuredIdentityBytes/measuredSavedBytes`
  与来源 URL）。每次提交生成回执；同一订正单/同一去重键已有生效补正时，再次提交只返回
  重复选择回执、不再新增对比记录，保证一次补正只交付一次。旧对比行永远不会被实测数据
  覆盖，新补正以新的 `COMP-xxxx` 记录交付并通过 `correctionId/sourceCompareCode/
  originalRawReading` 等字段保留完整出处。

验证：`npm run typecheck`、`npm run build` 通过；`src/domain/` 的校验与订正状态机
可用 esbuild 打包后在 Node 下跑断言；浏览器端已用 Playwright + 无头 Chromium 跑通
「合法登记 / `1.2.3KB` 被拒 / 真实 164·210 字节采样 / 领取审核 / 人工订正交付与
重复回执拦截 / 实测 `-46B` 交付 / 刷新持久化 / 预置历史误录叙事」全流程。
