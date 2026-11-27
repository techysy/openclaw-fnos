# enhancements —— 3.x 版本中的原创增强

这里放的是**生产版 3.4.3** 中由本项目原创的部分。

3.4.3 的完整构建内嵌了飞牛官方面板代码（`panel-src` 540K + `panel-ui` 1.9M），
不适合公开分发。但**这些增强本身**是独立可复用的，放在这里供参考与复用。

---

## 目录

```
enhancements/
├── inject/
│   ├── ocf-terminal.js      面板内置命令行（设备授权 / 清理模型 / 用户群）
│   └── ocf-model-picker.js  分组式模型选择器（94 模型 / 22 分组）
└── tools/
    ├── patch-official-server.sh   给官方 server 注入 schema 自愈
    └── preconfigure-10router.sh   预置 OpenAI 兼容模型服务
```

---

## inject/ —— 前端注入脚本

这两个脚本**不改官方 React bundle**，通过 `<script defer>` 注入，
用 MutationObserver / 轮询检测目标元素后挂载自己的 UI。

### ocf-terminal.js

面板右下角的「命令行」抽屉：

- 只允许执行 `openclaw` 子命令（argv 数组直传，**不经 shell**）
- 60 秒超时强制终止，stdout 截断 256KB
- 快捷命令：我的设备 / 运行状态 / 检查渠道 / 已装插件
- `devices list --json` 后自动生成**一键授权**按钮（免 SSH）
- 「清理失效模型」：拉取上游 `/v1/models`，移除已下架的模型
- 「用户群」：显示二维码

安全边界（实测）：

| 输入 | 结果 |
|---|---|
| `rm -rf /` | 400 拒绝（首参数必须是 openclaw） |
| `openclaw -- ; curl evil` | `;` 作为字面参数传入，无 shell 解释 |

### ocf-model-picker.js

模型编辑弹窗中的**常驻内联**选择器：

- 按 id 前缀分组（`combo` / `cbai` / `cbcn` …）
- 卡片网格 + 实时搜索 + 上下文长度 / 能力标签
- **点卡片立即添加**，无需确认按钮
- 隐藏官方原有的手动输入下拉，避免两套控件重叠

依赖后端接口（见下）：

```
POST /api/models/providers/ollama/discover   # 协议自适应：/vN 走 OpenAI，否则 Ollama
POST /api/models/providers/add-models
POST /api/models/prune
POST /api/terminal/exec
```

---

## tools/ —— 服务端补丁工具

### patch-official-server.sh

给官方 `server/index.js` 注入 **agent 数据库 schema 自愈**：

```
启动前 → 探测运行时 schema 下限（从 dist 里 grep userVersion < N）
       → 快照 db + WAL + SHM
       → openclaw doctor --fix --non-interactive
       → 按 schema 版本校验成败（不看退出码）
       → 失败则回滚
```

已验证链路：**v21 → v25**（OpenClaw 2026.10.8）。

脚本幂等，重复执行安全；原文件自动备份为 `.bak-schema-heal-<时间戳>`。

### preconfigure-10router.sh

把任意 OpenAI 兼容服务写成默认模型供应商，合并而非覆盖已有配置。

```bash
export TENROUTER_API_KEY="sk-..."        # 必填，无硬编码
export TENROUTER_BASE_URL="http://<ip>:20127/v1"
./preconfigure-10router.sh /path/to/openclaw.json
```

---

## 为什么单独拆出来

这份增强解决的是官方包在升级 OpenClaw 后的实际故障：

> 官方「检查更新」把 OpenClaw 升到 2026.10.8，但磁盘上的 agent 数据库仍是 schema v21。
> 新版运行时要求 v25，Gateway 在 `database-readiness` 阶段直接退出，端口从未监听，
> fnOS 显示"无法启动"。

官方给的出路是手动 `openclaw doctor --fix`，但那条命令要求没有写者持有数据库，
且失败后服务就是停着的。`patch-official-server.sh` 把这段做成启动流程的一部分。

详见仓库根目录的 [ARCHIVE.md](../ARCHIVE.md)（含 8 个实际踩过的坑）。

---

## 许可

本目录下的代码为本项目原创，MIT。不含飞牛官方代码。
