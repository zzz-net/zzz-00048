const express = require('express');
const { all } = require('../utils/db');
const { requireRole } = require('../middleware/auth');
const { roles } = require('../config');

const router = express.Router();

router.get('/', async (req, res) => {
  try {
    const { booking_id, user_id, action, start_time, end_time, page = 1, page_size = 50 } = req.query;

    let sql = `
      SELECT a.*,
             u.name as user_name,
             b.title as booking_title
      FROM audit_logs a
      JOIN users u ON a.user_id = u.id
      LEFT JOIN bookings b ON a.booking_id = b.id
      WHERE 1=1
    `;
    const params = [];

    if (booking_id) {
      sql += ' AND a.booking_id = ?';
      params.push(booking_id);
    }

    if (user_id) {
      sql += ' AND a.user_id = ?';
      params.push(user_id);
    }

    if (action) {
      sql += ' AND a.action = ?';
      params.push(action);
    }

    if (start_time) {
      sql += ' AND a.created_at >= ?';
      params.push(start_time);
    }

    if (end_time) {
      sql += ' AND a.created_at <= ?';
      params.push(end_time);
    }

    const countSql = sql.replace('SELECT a.*,', 'SELECT COUNT(*) as total,');
    const countResult = await all(countSql, params);
    const total = countResult[0]?.total || 0;

    sql += ' ORDER BY a.created_at DESC LIMIT ? OFFSET ?';
    params.push(parseInt(page_size), (parseInt(page) - 1) * parseInt(page_size));

    const logs = await all(sql, params);

    res.json({
      success: true,
      data: logs,
      pagination: {
        page: parseInt(page),
        page_size: parseInt(page_size),
        total,
        total_pages: Math.ceil(total / parseInt(page_size))
      }
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      error: err.message
    });
  }
});

router.get('/export', requireRole(roles.APPROVER), async (req, res) => {
  try {
    const { booking_id, user_id, action, start_time, end_time, format = 'json' } = req.query;

    let sql = `
      SELECT a.id,
             a.booking_id,
             b.title as booking_title,
             c.name as classroom_name,
             a.user_id,
             u.name as user_name,
             u.email as user_email,
             u.department as user_department,
             a.action,
             a.details,
             a.ip_address,
             a.created_at
      FROM audit_logs a
      JOIN users u ON a.user_id = u.id
      LEFT JOIN bookings b ON a.booking_id = b.id
      LEFT JOIN classrooms c ON b.classroom_id = c.id
      WHERE 1=1
    `;
    const params = [];

    if (booking_id) {
      sql += ' AND a.booking_id = ?';
      params.push(booking_id);
    }

    if (user_id) {
      sql += ' AND a.user_id = ?';
      params.push(user_id);
    }

    if (action) {
      sql += ' AND a.action = ?';
      params.push(action);
    }

    if (start_time) {
      sql += ' AND a.created_at >= ?';
      params.push(start_time);
    }

    if (end_time) {
      sql += ' AND a.created_at <= ?';
      params.push(end_time);
    }

    sql += ' ORDER BY a.created_at ASC';

    const logs = await all(sql, params);

    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');

    if (format === 'csv') {
      const headers = ['ID', '预约ID', '预约标题', '教室', '用户ID', '用户名', '用户邮箱', '部门', '操作', '详情', 'IP地址', '操作时间'];
      const csvContent = [
        headers.join(','),
        ...logs.map(log => [
          log.id,
          log.booking_id || '',
          `"${(log.booking_title || '').replace(/"/g, '""')}"`,
          `"${(log.classroom_name || '').replace(/"/g, '""')}"`,
          log.user_id,
          `"${log.user_name.replace(/"/g, '""')}"`,
          log.user_email,
          `"${(log.user_department || '').replace(/"/g, '""')}"`,
          log.action,
          `"${(log.details || '').replace(/"/g, '""')}"`,
          log.ip_address || '',
          log.created_at
        ].join(','))
      ].join('\n');

      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="audit_logs_${timestamp}.csv"`);
      res.send('\uFEFF' + csvContent);
    } else {
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="audit_logs_${timestamp}.json"`);
      res.json({
        success: true,
        export_time: new Date().toISOString(),
        total_records: logs.length,
        data: logs
      });
    }
  } catch (err) {
    res.status(500).json({
      success: false,
      error: err.message
    });
  }
});

module.exports = router;
