# Blinko API 端点查证记录（实现依据）

> 查证来源：
> 1. `github.com/blinko-space/blinko` 源码（main 分支 + tag 1.8.8）
> 2. **真实容器实测**：`http://192.168.16.5:1111`，服务器版本 1.8.8
> 实测日期：2026-12-19
> 目的：确保所有写操作基于真实存在的端点与字段，不编造。

## 一、重要发现：原定稿代码的登录端点是错的

| 项 | 定稿代码（错误） | 源码与实测确认 |
|---|---|---|
| 登录 | `POST /api/v1/auth/login` | `POST /api/auth/login` |
| 登录响应 | `data.access_token \|\| data.token ...` | `{ user, token }` |

实测：`/api/v1/auth/login` → 404；`/api/auth/login` + 账密 → 200 且返回 token。已修复，并保留老路径兼容回退。

## 二、认证方式

`getTokenFromRequest` 支持 `Authorization: Bearer <token>`（JWT 或 API token 均可），也支持 `?token=` 查询参数。

实测：无 Token 访问 `/api/v1/tags/list` → 401；带 Token → 200。

## 三、实测端点清单（服务器 1.8.8）

### 读取（全部实测通过）

| 功能 | 方法 | 路径 | 实测结果 |
|---|---|---|---|
| 服务器版本 | GET | `/api/v1/public/server-version` | 200，返回 `"1.8.8"` |
| 登录 | POST | `/api/auth/login` | 200，`{user, token}` |
| 标签列表 | GET | `/api/v1/tags/list` | 200，返回标签数组（5 个） |
| 笔记列表 | POST | `/api/v1/note/list` | 200，**直接返回数组**（非 `{data:[]}`） |
| 笔记详情 | POST | `/api/v1/note/detail` | 200 |

`note/list` 请求体实测可用：
```json
{ "page": 1, "size": 10, "type": -1, "isArchived": false, "isRecycle": false, "tagId": null }
```
- `type`: `-1`=全部, `0`=BLINKO(闪念), `1`=NOTE(笔记), `2`=TODO(待办) —— 来源 `shared/lib/types.ts` 的 `NoteType` 枚举，OpenAPI 中 `type` 的 enum 为 `[0,1,2]` 或 `-1`
- `hasTodo: true` 是**内容过滤**，不是待办类型过滤。来源 `server/routerTrpc/note.ts`：
  `where.OR = [content contains '- [ ]', '- [x]', '* [ ]', '* [x]']`（大小写不敏感）。
  因此"待办类型"应使用 `type: 2`，`hasTodo` 只筛出内容含 Markdown 待办项的笔记。

### 写入（全部实测通过）

| 功能 | 方法 | 路径 | 请求体 | 实测 |
|---|---|---|---|---|
| 创建/更新笔记 | POST | `/api/v1/note/upsert` | `{content, type, attachments, id?, isTop?, isArchived?}` | 200，返回笔记对象含 id |
| 归档/取消归档 | POST | `/api/v1/note/batch-update` | `{ids, type:-1, isArchived, isRecycle:null}` | 200 |
| 移至回收站 | POST | `/api/v1/note/batch-trash` | `{ids}` | 200 |
| 彻底删除 | POST | `/api/v1/note/batch-delete` | `{ids}` | 200 |

> **修正记录**：之前基于 main 分支单行 grep 误判 upsert 为 tRPC 端点。实际上 1.8.8 源码里 `upsert` 的 openapi meta 是多行格式（`/v1/note/upsert`），真实容器也确认 `/api/trpc/note.upsert` 返回 404 "No procedure found"。现已全部改为 REST 端点，普通 JSON body（**不需要**包 `json` 字段）。

## 四、真实笔记数据结构（1.8.8）

```js
{
  id, type, content, isArchived, isRecycle, isShare, isTop,
  createdAt, updatedAt,
  attachments: [{ id, name, path: "/api/file/pic01.png", size, type, ... }],
  tags: [{ tag: { id, name, icon, parent } }],
  comments: [],
  _count, references, referencedBy, ...
}
```

**关键发现：**

1. **没有 `title` 字段**：标题是 content 第一行 markdown `# xxx`。Blinko 允许 `#` 后**无空格**（如 `#Welcome/Attachment`），代码已兼容两种写法，并从正文里去掉首行标题避免重复。
2. **标签结构**：`tags[].tag.name`，代码已兼容。
3. **附件路径**：`/api/file/xxx.png`，拼接 baseUrl 后带 Token 可直接访问（实测 200 image/png）。
4. **附件可能是非图片**：真实数据里有 `story.txt`（type 为空），代码已过滤，只渲染图片类附件。

## 五、NoteType 枚举

`shared/lib/types.ts`：`BLINKO=0, NOTE=1, TODO=2`。

## 六、响应兼容策略

`note/list` 在不同版本可能返回 `{data:[]}` 或直接数组，代码的 `unwrapList` 同时兼容两种；也兼容 `list`/`result`/`items` 及 `result.data.json` 等变体。

## 七、实测结论

- 读取类 7/8 通过（唯一失败项是老登录路径 404，属预期兼容探测）
- 写操作类 13/13 通过
- 真实容器 E2E 12/12 通过（含快速发布、待办回写、归档、图片展开）
- 所有测试数据均已创建后删除，未污染容器原有笔记
