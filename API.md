# 培训教室预约 JSON API

## 一、项目概述

基于 Node.js + Express + SQLite3 的本地培训教室预约管理系统，支持教室配置、预约申请、审批管理、冲突检测、审计导出等完整功能。所有数据持久化存储在 SQLite 数据库文件中，服务重启后数据完整保留。

## 二、快速开始

### 2.1 环境要求
- Node.js >= 14.0.0
- npm >= 6.0.0

### 2.2 安装依赖
```bash
npm install
```

### 2.3 初始化数据库
```bash
# 初始化数据库表结构
npm run init

# 导入样例数据
npm run seed

# 或者一键执行
npm run setup
```

### 2.4 启动服务
```bash
npm start
```

服务默认运行在 `http://localhost:3000`

### 2.5 健康检查
```bash
curl http://localhost:3000/api/health
```

## 三、认证方式

系统通过请求头 `X-User-Id` 进行用户身份认证，值为用户 ID。

**样例用户：**
| ID | 姓名 | 角色 | 部门 |
|----|------|------|------|
| 1 | 张三 | applicant(申请人) | 技术部 |
| 2 | 李四 | applicant(申请人) | 市场部 |
| 3 | 王五 | applicant(申请人) | 人事部 |
| 4 | 赵六 | approver(审批人) | 行政部 |
| 5 | 钱七 | approver(审批人) | 行政部 |

## 四、核心数据模型

### 4.1 教室 (classrooms)
- id: 主键
- name: 教室名称
- capacity: 容量（人数）
- location: 位置
- description: 描述
- is_active: 是否启用
- created_at, updated_at: 时间戳

### 4.2 设备 (devices)
- id: 主键
- name: 设备名称
- description: 设备描述

### 4.3 预约 (bookings)
- id: 主键
- classroom_id: 教室ID
- applicant_id: 申请人ID
- approver_id: 审批人ID
- title: 预约标题
- description: 描述
- attendee_count: 参会人数
- start_time: 开始时间
- end_time: 结束时间
- status: 状态 (pending/approved/rejected/cancelled)
- approval_comment: 审批意见
- rejection_reason: 驳回原因
- cancel_reason: 取消原因
- cancelled_by, cancelled_at: 取消信息
- approved_at, rejected_at: 审批时间

### 4.4 审计日志 (audit_logs)
- id: 主键
- booking_id: 关联预约ID
- user_id: 操作用户ID
- action: 操作类型 (create/update/approve/reject/cancel)
- details: 操作详情
- ip_address: 操作IP
- created_at: 操作时间

## 五、API 接口列表

### 5.1 教室管理

#### GET /api/classrooms - 查询教室列表
**查询参数：**
- `capacity`: 最小容量，如 `?capacity=20`
- `device_id`: 设备ID，筛选包含指定设备的教室，如 `?device_id=1`
- `is_active`: 是否启用，`true` 或 `false`
- `search`: 关键词搜索（名称、位置、描述）

#### GET /api/classrooms/:id - 获取教室详情

#### POST /api/classrooms - 创建教室（审批人权限）
**请求体：**
```json
{
  "name": "培训室A",
  "capacity": 30,
  "location": "3楼301室",
  "description": "大型培训教室",
  "devices": [
    {"device_id": 1, "quantity": 1},
    {"device_id": 2, "quantity": 2}
  ]
}
```

#### PUT /api/classrooms/:id - 更新教室（审批人权限）

#### DELETE /api/classrooms/:id - 删除教室（审批人权限）

### 5.2 设备管理

#### GET /api/devices - 设备列表
#### GET /api/devices/:id - 设备详情
#### POST /api/devices - 创建设备（审批人）
#### PUT /api/devices/:id - 更新设备（审批人）
#### DELETE /api/devices/:id - 删除设备（审批人）

### 5.3 用户管理

#### GET /api/users - 用户列表
**查询参数：**
- `role`: 角色筛选，`applicant` 或 `approver`
- `department`: 部门关键词

#### GET /api/users/:id - 用户详情
#### POST /api/users - 创建用户
#### PUT /api/users/:id - 更新用户
#### DELETE /api/users/:id - 删除用户

### 5.4 预约管理

#### GET /api/bookings - 查询预约列表
**查询参数：**
- `classroom_id`: 教室ID
- `applicant_id`: 申请人ID
- `status`: 状态 (pending/approved/rejected/cancelled)
- `date`: 指定日期，格式 `YYYY-MM-DD`
- `start_time`: 开始时间范围
- `end_time`: 结束时间范围
- `include_cancelled`: 是否包含已取消，默认 `true`
- `page`: 页码，默认 1
- `page_size`: 每页数量，默认 20

#### GET /api/bookings/:id - 预约详情（含审计日志）

#### GET /api/bookings/conflicts - 冲突检测
**查询参数：**
- `classroom_id`: 教室ID（必填）
- `start_time`: 开始时间（必填）
- `end_time`: 结束时间（必填）
- `exclude_booking_id`: 排除的预约ID（更新时使用）

#### POST /api/bookings - 创建预约申请
**请求体：**
```json
{
  "classroom_id": 1,
  "title": "技术培训",
  "description": "Node.js 进阶培训",
  "attendee_count": 20,
  "start_time": "2026-06-15 09:00:00",
  "end_time": "2026-06-15 12:00:00"
}
```

#### PUT /api/bookings/:id - 更新预约（仅待审批状态）

#### POST /api/bookings/:id/cancel - 取消预约
**请求体：**
```json
{
  "cancel_reason": "培训时间调整"
}
```

### 5.5 审批管理

#### POST /api/bookings/:id/approve - 审批通过（审批人权限）
**请求体：**
```json
{
  "approval_comment": "同意，设备已准备好"
}
```

#### POST /api/bookings/:id/reject - 审批驳回（审批人权限）
**请求体：**
```json
{
  "rejection_reason": "该时段已有重要会议安排"
}
```

### 5.6 审计日志

#### GET /api/audit - 查询审计日志
**查询参数：**
- `booking_id`: 预约ID
- `user_id`: 用户ID
- `action`: 操作类型 (create/update/approve/reject/cancel)
- `start_time`, `end_time`: 时间范围
- `page`, `page_size`: 分页

#### GET /api/audit/export - 导出审计日志（审批人权限）
**查询参数：**
- `format`: 导出格式，`json`（默认）或 `csv`
- 其他筛选参数同上

## 六、主流程 Curl 调用链

### 6.1 成功流程：申请带投影的教室 → 审批通过 → 取消释放

**步骤1：查询带投影仪的教室（设备ID=1是投影仪）**
```bash
curl -H "X-User-Id: 1" \
  "http://localhost:3000/api/classrooms?device_id=1"
```

**步骤2：检查目标时段是否有冲突**
```bash
curl -H "X-User-Id: 1" \
  "http://localhost:3000/api/bookings/conflicts?classroom_id=1&start_time=2026-06-20%2009:00:00&end_time=2026-06-20%2012:00:00"
```

**步骤3：申请人张三创建预约申请**
```bash
curl -X POST -H "X-User-Id: 1" \
  -H "Content-Type: application/json" \
  -d '{
    "classroom_id": 1,
    "title": "技术部季度培训",
    "description": "Q3技术规划与新框架学习",
    "attendee_count": 25,
    "start_time": "2026-06-20 09:00:00",
    "end_time": "2026-06-20 12:00:00"
  }' \
  http://localhost:3000/api/bookings
```

**步骤4：查看预约详情（获取预约ID）**
```bash
curl -H "X-User-Id: 1" \
  "http://localhost:3000/api/bookings?status=pending"
```

**步骤5：审批人赵六审批通过（注意：不能用申请人ID=1审批）**
```bash
curl -X POST -H "X-User-Id: 4" \
  -H "Content-Type: application/json" \
  -d '{"approval_comment": "同意申请，请提前15分钟到场准备设备"}' \
  http://localhost:3000/api/bookings/3/approve
```

**步骤6：确认预约状态已变为 approved**
```bash
curl -H "X-User-Id: 1" \
  "http://localhost:3000/api/bookings/3"
```

**步骤7：申请人取消预约（释放资源）**
```bash
curl -X POST -H "X-User-Id: 1" \
  -H "Content-Type: application/json" \
  -d '{"cancel_reason": "培训计划调整，改期进行"}' \
  http://localhost:3000/api/bookings/3/cancel
```

**步骤8：验证时段已释放（冲突检测应该无冲突）**
```bash
curl -H "X-User-Id: 1" \
  "http://localhost:3000/api/bookings/conflicts?classroom_id=1&start_time=2026-06-20%2009:00:00&end_time=2026-06-20%2012:00:00"
```

### 6.2 失败路径测试

**失败1：时间格式错误**
```bash
curl -X POST -H "X-User-Id: 1" \
  -H "Content-Type: application/json" \
  -d '{
    "classroom_id": 1,
    "title": "测试",
    "attendee_count": 10,
    "start_time": "2026/06/20 09:00",
    "end_time": "2026-06-20 12:00:00"
  }' \
  http://localhost:3000/api/bookings
```

**失败2：容量不满足（培训室B容量15人，申请20人）**
```bash
curl -X POST -H "X-User-Id: 1" \
  -H "Content-Type: application/json" \
  -d '{
    "classroom_id": 2,
    "title": "测试",
    "attendee_count": 20,
    "start_time": "2026-06-21 09:00:00",
    "end_time": "2026-06-21 12:00:00"
  }' \
  http://localhost:3000/api/bookings
```

**失败3：普通申请人审批自己的单据**
```bash
# 先创建一个预约
curl -X POST -H "X-User-Id: 1" \
  -H "Content-Type: application/json" \
  -d '{
    "classroom_id": 2,
    "title": "审批测试",
    "attendee_count": 10,
    "start_time": "2026-06-22 09:00:00",
    "end_time": "2026-06-22 12:00:00"
  }' \
  http://localhost:3000/api/bookings

# 尝试用申请人自己审批（X-User-Id=1）
curl -X POST -H "X-User-Id: 1" \
  -H "Content-Type: application/json" \
  -d '{"approval_comment": "同意"}' \
  http://localhost:3000/api/bookings/4/approve
```

**失败4：同一教室重叠预约**
```bash
# 先创建第一个预约并审批
curl -X POST -H "X-User-Id: 1" \
  -H "Content-Type: application/json" \
  -d '{
    "classroom_id": 1,
    "title": "第一个预约",
    "attendee_count": 10,
    "start_time": "2026-06-23 09:00:00",
    "end_time": "2026-06-23 11:00:00"
  }' \
  http://localhost:3000/api/bookings

curl -X POST -H "X-User-Id: 4" \
  -H "Content-Type: application/json" \
  -d '{}' \
  http://localhost:3000/api/bookings/5/approve

# 尝试创建重叠时段的预约（10:00-12:00 与 09:00-11:00 重叠）
curl -X POST -H "X-User-Id: 2" \
  -H "Content-Type: application/json" \
  -d '{
    "classroom_id": 1,
    "title": "重叠预约测试",
    "attendee_count": 10,
    "start_time": "2026-06-23 10:00:00",
    "end_time": "2026-06-23 12:00:00"
  }' \
  http://localhost:3000/api/bookings
```

### 6.3 审计导出

**导出 JSON 格式**
```bash
curl -H "X-User-Id: 4" \
  -o audit_export.json \
  "http://localhost:3000/api/audit/export?format=json"
```

**导出 CSV 格式**
```bash
curl -H "X-User-Id: 4" \
  -o audit_export.csv \
  "http://localhost:3000/api/audit/export?format=csv"
```

**按条件导出**
```bash
curl -H "X-User-Id: 4" \
  -o audit_approved.json \
  "http://localhost:3000/api/audit/export?action=approve&format=json"
```

## 七、常用查询示例

### 7.1 查询所有可用教室（容量>=20，带投影仪）
```bash
curl -H "X-User-Id: 1" \
  "http://localhost:3000/api/classrooms?capacity=20&device_id=1&is_active=true"
```

### 7.2 查询某人的所有预约
```bash
curl -H "X-User-Id: 1" \
  "http://localhost:3000/api/bookings?applicant_id=1&include_cancelled=false"
```

### 7.3 查询某天所有预约
```bash
curl -H "X-User-Id: 1" \
  "http://localhost:3000/api/bookings?date=2026-06-20"
```

### 7.4 查询所有待审批预约
```bash
curl -H "X-User-Id: 4" \
  "http://localhost:3000/api/bookings?status=pending"
```

### 7.5 查看某预约的完整操作历史
```bash
curl -H "X-User-Id: 1" \
  "http://localhost:3000/api/bookings/1"
```

## 八、数据持久化验证

服务使用 SQLite 文件数据库（`data/classroom_booking.db`），所有状态持久化保存：

1. **预约状态**：pending/approved/rejected/cancelled 重启后保持不变
2. **取消历史**：cancelled_by、cancelled_at、cancel_reason 完整保留
3. **审批意见**：approval_comment、rejection_reason 完整保留
4. **审计日志**：所有操作记录永久保存，可导出

**验证方法：**
1. 完成若干预约操作后停止服务（Ctrl+C）
2. 重新启动 `npm start`
3. 查询预约详情和审计日志，确认数据完整

## 九、业务规则

1. **预约时间限制**：
   - 只能预约未来30天内
   - 可预约时段 08:00 - 20:00
   - 最少预约时长30分钟

2. **权限规则**：
   - 申请人只能修改/取消自己的预约
   - 审批人不能审批自己创建的预约
   - 教室/设备配置仅审批人可修改

3. **状态流转**：
   - pending → approved / rejected
   - pending / approved → cancelled
   - 终态（approved/rejected/cancelled）不可再审批
