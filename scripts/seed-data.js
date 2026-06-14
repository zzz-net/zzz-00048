const sqlite3 = require('sqlite3').verbose();
const path = require('path');

const dbPath = path.join(__dirname, '..', 'data', 'classroom_booking.db');
const db = new sqlite3.Database(dbPath);

db.serialize(() => {
  const stmtUser = db.prepare(
    'INSERT OR IGNORE INTO users (name, email, role, department) VALUES (?, ?, ?, ?)'
  );
  
  stmtUser.run('张三', 'zhangsan@example.com', 'applicant', '技术部');
  stmtUser.run('李四', 'lisi@example.com', 'applicant', '市场部');
  stmtUser.run('王五', 'wangwu@example.com', 'applicant', '人事部');
  stmtUser.run('赵六', 'zhaoliu@example.com', 'approver', '行政部');
  stmtUser.run('钱七', 'qianqi@example.com', 'approver', '行政部');
  stmtUser.finalize();

  const stmtDevice = db.prepare(
    'INSERT OR IGNORE INTO devices (name, description) VALUES (?, ?)'
  );
  
  stmtDevice.run('投影仪', '高清激光投影仪');
  stmtDevice.run('白板', '可擦写白板');
  stmtDevice.run('视频会议系统', 'Zoom/Teams兼容');
  stmtDevice.run('音响系统', '无线麦克风+音箱');
  stmtDevice.run('笔记本电脑', '备用演示电脑');
  stmtDevice.finalize();

  const stmtClassroom = db.prepare(
    'INSERT OR IGNORE INTO classrooms (name, capacity, location, description) VALUES (?, ?, ?, ?)'
  );
  
  stmtClassroom.run('培训室A', 30, '3楼301室', '大型培训教室，适合部门培训');
  stmtClassroom.run('培训室B', 15, '3楼302室', '中型研讨教室，适合小组讨论');
  stmtClassroom.run('会议室C', 10, '2楼201室', '小型会议室，适合部门会议');
  stmtClassroom.run('多功能厅', 80, '1楼大厅', '大型多功能厅，适合公司级会议');
  stmtClassroom.finalize();

  const stmtClassroomDevice = db.prepare(
    'INSERT OR IGNORE INTO classroom_devices (classroom_id, device_id, quantity) VALUES (?, ?, ?)'
  );
  
  stmtClassroomDevice.run(1, 1, 1);
  stmtClassroomDevice.run(1, 2, 2);
  stmtClassroomDevice.run(1, 3, 1);
  stmtClassroomDevice.run(1, 4, 1);
  
  stmtClassroomDevice.run(2, 1, 1);
  stmtClassroomDevice.run(2, 2, 1);
  
  stmtClassroomDevice.run(3, 2, 1);
  stmtClassroomDevice.run(3, 3, 1);
  
  stmtClassroomDevice.run(4, 1, 2);
  stmtClassroomDevice.run(4, 3, 1);
  stmtClassroomDevice.run(4, 4, 1);
  stmtClassroomDevice.run(4, 5, 2);
  stmtClassroomDevice.finalize();

  const stmtBooking = db.prepare(
    `INSERT OR IGNORE INTO bookings 
     (classroom_id, applicant_id, approver_id, title, description, attendee_count, 
      start_time, end_time, status, approval_comment, approved_at) 
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  
  const now = new Date();
  const tomorrow = new Date(now.getTime() + 24 * 60 * 60 * 1000);
  const dayAfter = new Date(now.getTime() + 48 * 60 * 60 * 1000);
  
  const formatDate = (d) => {
    return d.toISOString().replace('T', ' ').substring(0, 19);
  };
  
  const startTime1 = new Date(tomorrow.setHours(9, 0, 0, 0));
  const endTime1 = new Date(tomorrow.setHours(12, 0, 0, 0));
  
  const startTime2 = new Date(dayAfter.setHours(14, 0, 0, 0));
  const endTime2 = new Date(dayAfter.setHours(17, 0, 0, 0));
  
  stmtBooking.run(
    2, 2, 4, '市场部季度总结会', 'Q2市场业绩总结和Q3规划',
    12, formatDate(startTime1), formatDate(endTime1), 
    'approved', '会议室符合需求，已批准', formatDate(now)
  );
  
  stmtBooking.run(
    3, 3, 5, '新员工入职培训', '6月新员工入职培训',
    8, formatDate(startTime2), formatDate(endTime2), 
    'approved', '时间和人数都合适', formatDate(now)
  );
  stmtBooking.finalize();

  const stmtAudit = db.prepare(
    'INSERT OR IGNORE INTO audit_logs (booking_id, user_id, action, details) VALUES (?, ?, ?, ?)'
  );
  
  stmtAudit.run(1, 2, 'create', '创建预约申请：市场部季度总结会');
  stmtAudit.run(1, 4, 'approve', '审批通过，备注：会议室符合需求');
  stmtAudit.run(2, 3, 'create', '创建预约申请：新员工入职培训');
  stmtAudit.run(2, 5, 'approve', '审批通过，备注：时间和人数都合适');
  stmtAudit.finalize();

  console.log('样例数据初始化完成');
  console.log('');
  console.log('=== 样例用户 ===');
  console.log('申请人: 张三(ID:1), 李四(ID:2), 王五(ID:3)');
  console.log('审批人: 赵六(ID:4), 钱七(ID:5)');
  console.log('');
  console.log('=== 样例教室 ===');
  console.log('培训室A(ID:1) - 30人 - 带投影仪、白板、视频会议、音响');
  console.log('培训室B(ID:2) - 15人 - 带投影仪、白板');
  console.log('会议室C(ID:3) - 10人 - 带白板、视频会议');
  console.log('多功能厅(ID:4) - 80人 - 带双投影仪、视频会议、音响、笔记本电脑');
  console.log('');
  console.log('=== 样例预约 ===');
  console.log('预约#1: 培训室B - 李四申请 - 已批准 - 明天 09:00-12:00');
  console.log('预约#2: 会议室C - 王五申请 - 已批准 - 后天 14:00-17:00');
});

db.close();
