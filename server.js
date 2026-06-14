const express = require('express');
const config = require('./config');
const { authenticate } = require('./middleware/auth');

const classroomRoutes = require('./routes/classrooms');
const deviceRoutes = require('./routes/devices');
const userRoutes = require('./routes/users');
const bookingRoutes = require('./routes/bookings');
const approvalRoutes = require('./routes/approval');
const auditRoutes = require('./routes/audit');
const maintenanceRoutes = require('./routes/maintenance');
const webhookRoutes = require('./routes/webhooks');
const { closeDb } = require('./utils/db');

const app = express();

app.use(express.json({ limit: '1mb' }));

app.use((req, res, next) => {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  next();
});

app.get('/api/health', (req, res) => {
  res.json({
    success: true,
    message: '教室预约 API 服务运行正常',
    timestamp: new Date().toISOString()
  });
});

app.use('/api/classrooms', authenticate, classroomRoutes);
app.use('/api/devices', authenticate, deviceRoutes);
app.use('/api/users', authenticate, userRoutes);
app.use('/api/bookings', authenticate, bookingRoutes);
app.use('/api/bookings', authenticate, approvalRoutes);
app.use('/api/audit', authenticate, auditRoutes);
app.use('/api/maintenance', authenticate, maintenanceRoutes);
app.use('/api/webhooks', authenticate, webhookRoutes);

app.use((req, res) => {
  res.status(404).json({
    success: false,
    error: '接口不存在',
    path: req.path
  });
});

app.use((err, req, res, next) => {
  console.error('服务器错误:', err);
  res.status(500).json({
    success: false,
    error: '服务器内部错误',
    message: err.message
  });
});

const server = app.listen(config.port, () => {
  console.log('========================================');
  console.log('  教室预约 API 服务已启动');
  console.log(`  服务地址: http://localhost:${config.port}`);
  console.log(`  健康检查: http://localhost:${config.port}/api/health`);
  console.log('========================================');
  console.log('');
  console.log('  接口前缀: /api');
  console.log('  认证方式: 请求头 X-User-Id = 用户ID');
  console.log('');
  console.log('  主要接口:');
  console.log('  GET    /api/classrooms          - 教室列表');
  console.log('  GET    /api/classrooms/:id      - 教室详情');
  console.log('  POST   /api/classrooms          - 创建教室(审批人)');
  console.log('  PUT    /api/classrooms/:id      - 更新教室(审批人)');
  console.log('  DELETE /api/classrooms/:id      - 删除教室(审批人)');
  console.log('');
  console.log('  GET    /api/bookings            - 预约列表');
  console.log('  GET    /api/bookings/:id        - 预约详情');
  console.log('  GET    /api/bookings/conflicts  - 冲突检测');
  console.log('  POST   /api/bookings            - 创建预约');
  console.log('  PUT    /api/bookings/:id        - 更新预约');
  console.log('  POST   /api/bookings/:id/cancel - 取消预约');
  console.log('  POST   /api/bookings/:id/approve - 审批通过(审批人)');
  console.log('  POST   /api/bookings/:id/reject  - 审批驳回(审批人)');
  console.log('');
  console.log('  GET    /api/audit               - 审计日志');
  console.log('  GET    /api/audit/export        - 导出审计(审批人)');
  console.log('');
  console.log('  维护窗口接口 (审批人管理):');
  console.log('  GET    /api/maintenance          - 维护窗口列表');
  console.log('  GET    /api/maintenance/:id      - 维护窗口详情');
  console.log('  POST   /api/maintenance          - 创建维护窗口(审批人)');
  console.log('  PUT    /api/maintenance/:id      - 更新维护窗口(审批人)');
  console.log('  DELETE /api/maintenance/:id      - 删除维护窗口(审批人)');
  console.log('');
  console.log('  Webhook 接口 (审批人管理):');
  console.log('  GET    /api/webhooks/configs     - Webhook配置列表');
  console.log('  GET    /api/webhooks/configs/:id - Webhook配置详情');
  console.log('  POST   /api/webhooks/configs    - 创建Webhook配置(审批人)');
  console.log('  PUT    /api/webhooks/configs/:id - 更新Webhook配置(审批人)');
  console.log('  DELETE /api/webhooks/configs/:id - 删除Webhook配置(审批人)');
  console.log('  GET    /api/webhooks/logs        - Webhook发送日志');
  console.log('  GET    /api/webhooks/logs/:id   - Webhook日志详情');
  console.log('  POST   /api/webhooks/logs/:id/retry - 重发Webhook(审批人)');
  console.log('========================================');
});

function gracefulShutdown(signal) {
  console.log(`\n收到 ${signal} 信号，正在优雅关闭服务器...`);
  server.close(() => {
    console.log('HTTP 服务器已关闭');
    closeDb();
    console.log('数据库连接已关闭');
    process.exit(0);
  });
  
  setTimeout(() => {
    console.error('强制关闭超时，直接退出');
    closeDb();
    process.exit(1);
  }, 5000);
}

process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));

module.exports = app;
