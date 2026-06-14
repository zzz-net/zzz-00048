const express = require('express');
const { run, get, all, runTransaction } = require('../utils/db');
const { validateBookingTime, validateCapacity } = require('../utils/validators');
const { checkConflicts, logAudit, getClientIp } = require('../utils/booking-utils');
const { bookingStatus, roles, auditActions } = require('../config');
const { triggerWebhooks } = require('../utils/webhook');

const router = express.Router();

router.get('/', async (req, res) => {
  try {
    const { 
      classroom_id, applicant_id, status, start_time, end_time,
      date, include_cancelled = 'true', page = 1, page_size = 20
    } = req.query;
    
    let sql = `
      SELECT b.*,
             c.name as classroom_name, c.location, c.capacity,
             ua.name as applicant_name, ua.email as applicant_email, ua.department as applicant_department,
             uap.name as approver_name
      FROM bookings b
      JOIN classrooms c ON b.classroom_id = c.id
      JOIN users ua ON b.applicant_id = ua.id
      LEFT JOIN users uap ON b.approver_id = uap.id
      WHERE 1=1
    `;
    const params = [];
    
    if (classroom_id) {
      sql += ' AND b.classroom_id = ?';
      params.push(classroom_id);
    }
    
    if (applicant_id) {
      sql += ' AND b.applicant_id = ?';
      params.push(applicant_id);
    }
    
    if (status) {
      sql += ' AND b.status = ?';
      params.push(status);
    }
    
    if (include_cancelled === 'false') {
      sql += " AND b.status != 'cancelled'";
    }
    
    if (date) {
      sql += ' AND DATE(b.start_time) = DATE(?)';
      params.push(date);
    }
    
    if (start_time) {
      sql += ' AND b.start_time >= ?';
      params.push(start_time);
    }
    
    if (end_time) {
      sql += ' AND b.end_time <= ?';
      params.push(end_time);
    }
    
    const countSql = sql.replace('SELECT b.*,', 'SELECT COUNT(*) as total,');
    const countResult = await get(countSql, params);
    const total = countResult.total;
    
    sql += ' ORDER BY b.start_time DESC LIMIT ? OFFSET ?';
    params.push(parseInt(page_size), (parseInt(page) - 1) * parseInt(page_size));
    
    const bookings = await all(sql, params);
    
    res.json({
      success: true,
      data: bookings,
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

router.get('/conflicts', async (req, res) => {
  try {
    const { classroom_id, start_time, end_time, exclude_booking_id } = req.query;
    
    if (!classroom_id || !start_time || !end_time) {
      return res.status(400).json({
        success: false,
        error: 'classroom_id, start_time, end_time 为必填参数'
      });
    }
    
    const timeValidation = validateBookingTime(start_time, end_time);
    if (!timeValidation.valid) {
      return res.status(400).json({
        success: false,
        error: timeValidation.error
      });
    }
    
    const result = await checkConflicts(
      classroom_id,
      timeValidation.start,
      timeValidation.end,
      exclude_booking_id
    );
    
    res.json({
      success: true,
      data: result
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      error: err.message
    });
  }
});

router.get('/:id', async (req, res) => {
  try {
    const { id } = req.params;
    
    const booking = await get(`
      SELECT b.*,
             c.name as classroom_name, c.location, c.capacity,
             ua.name as applicant_name, ua.email as applicant_email, ua.department as applicant_department,
             uap.name as approver_name
      FROM bookings b
      JOIN classrooms c ON b.classroom_id = c.id
      JOIN users ua ON b.applicant_id = ua.id
      LEFT JOIN users uap ON b.approver_id = uap.id
      WHERE b.id = ?
    `, [id]);
    
    if (!booking) {
      return res.status(404).json({
        success: false,
        error: '预约不存在'
      });
    }
    
    const auditLogs = await all(`
      SELECT a.*, u.name as user_name
      FROM audit_logs a
      JOIN users u ON a.user_id = u.id
      WHERE a.booking_id = ?
      ORDER BY a.created_at ASC
    `, [id]);
    
    booking.audit_logs = auditLogs;
    
    res.json({
      success: true,
      data: booking
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      error: err.message
    });
  }
});

router.post('/', async (req, res) => {
  try {
    const { user } = req;
    const { classroom_id, title, description, attendee_count, start_time, end_time } = req.body;
    
    if (!classroom_id || !title || !attendee_count || !start_time || !end_time) {
      return res.status(400).json({
        success: false,
        error: 'classroom_id, title, attendee_count, start_time, end_time 为必填项'
      });
    }
    
    if (user.role !== roles.APPLICANT && user.role !== roles.APPROVER) {
      return res.status(403).json({
        success: false,
        error: '只有申请人或审批人可以创建预约'
      });
    }
    
    const timeValidation = validateBookingTime(start_time, end_time);
    if (!timeValidation.valid) {
      return res.status(400).json({
        success: false,
        error: timeValidation.error
      });
    }
    
    const classroom = await get('SELECT * FROM classrooms WHERE id = ? AND is_active = 1', [classroom_id]);
    if (!classroom) {
      return res.status(400).json({
        success: false,
        error: '教室不存在或未启用'
      });
    }
    
    const capacityValidation = validateCapacity(attendee_count, classroom.capacity);
    if (!capacityValidation.valid) {
      return res.status(400).json({
        success: false,
        error: capacityValidation.error
      });
    }
    
    const conflictResult = await checkConflicts(
      classroom_id,
      timeValidation.start,
      timeValidation.end
    );
    
    if (conflictResult.hasConflict) {
      return res.status(409).json({
        success: false,
        error: '该时段存在预约冲突',
        conflicts: conflictResult.conflicts
      });
    }
    
    const result = await run(`
      INSERT INTO bookings 
        (classroom_id, applicant_id, title, description, attendee_count, start_time, end_time, status)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `, [
      classroom_id,
      user.id,
      title,
      description,
      attendee_count,
      timeValidation.start,
      timeValidation.end,
      bookingStatus.PENDING
    ]);
    
    const bookingId = result.lastID;
    
    await logAudit(
      bookingId,
      user.id,
      auditActions.CREATE,
      `创建预约申请：${title}，时间：${timeValidation.start} 至 ${timeValidation.end}`,
      getClientIp(req)
    );
    
    res.status(201).json({
      success: true,
      message: '预约申请创建成功',
      data: { id: bookingId, status: bookingStatus.PENDING }
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      error: err.message
    });
  }
});

router.put('/:id', async (req, res) => {
  try {
    const { user } = req;
    const { id } = req.params;
    const { title, description, attendee_count, start_time, end_time, classroom_id } = req.body;
    
    const booking = await get('SELECT * FROM bookings WHERE id = ?', [id]);
    if (!booking) {
      return res.status(404).json({
        success: false,
        error: '预约不存在'
      });
    }
    
    if (booking.status !== bookingStatus.PENDING) {
      return res.status(400).json({
        success: false,
        error: '只能修改待审批状态的预约'
      });
    }
    
    if (booking.applicant_id !== user.id && user.role !== roles.APPROVER) {
      return res.status(403).json({
        success: false,
        error: '只能修改自己创建的预约'
      });
    }
    
    let finalClassroomId = classroom_id || booking.classroom_id;
    let finalStartTime = start_time ? null : booking.start_time;
    let finalEndTime = end_time ? null : booking.end_time;
    
    if (start_time || end_time) {
      const timeValidation = validateBookingTime(
        start_time || booking.start_time,
        end_time || booking.end_time
      );
      if (!timeValidation.valid) {
        return res.status(400).json({
          success: false,
          error: timeValidation.error
        });
      }
      finalStartTime = timeValidation.start;
      finalEndTime = timeValidation.end;
    }
    
    if (attendee_count !== undefined || classroom_id) {
      const classroom = await get('SELECT * FROM classrooms WHERE id = ? AND is_active = 1', [finalClassroomId]);
      if (!classroom) {
        return res.status(400).json({
          success: false,
          error: '教室不存在或未启用'
        });
      }
      
      const capacityValidation = validateCapacity(
        attendee_count !== undefined ? attendee_count : booking.attendee_count,
        classroom.capacity
      );
      if (!capacityValidation.valid) {
        return res.status(400).json({
          success: false,
          error: capacityValidation.error
        });
      }
    }
    
    if (classroom_id || start_time || end_time) {
      const conflictResult = await checkConflicts(
        finalClassroomId,
        finalStartTime,
        finalEndTime,
        id
      );
      
      if (conflictResult.hasConflict) {
        return res.status(409).json({
          success: false,
          error: '该时段存在预约冲突',
          conflicts: conflictResult.conflicts
        });
      }
    }
    
    const updates = [];
    const params = [];
    
    if (title !== undefined) {
      updates.push('title = ?');
      params.push(title);
    }
    if (description !== undefined) {
      updates.push('description = ?');
      params.push(description);
    }
    if (attendee_count !== undefined) {
      updates.push('attendee_count = ?');
      params.push(attendee_count);
    }
    if (classroom_id !== undefined) {
      updates.push('classroom_id = ?');
      params.push(classroom_id);
    }
    if (start_time !== undefined) {
      updates.push('start_time = ?');
      params.push(finalStartTime);
    }
    if (end_time !== undefined) {
      updates.push('end_time = ?');
      params.push(finalEndTime);
    }
    
    if (updates.length > 0) {
      updates.push('updated_at = CURRENT_TIMESTAMP');
      params.push(id);
      await run(`UPDATE bookings SET ${updates.join(', ')} WHERE id = ?`, params);
      
      await logAudit(
        id,
        user.id,
        auditActions.UPDATE,
        `修改预约信息`,
        getClientIp(req)
      );
    }
    
    res.json({
      success: true,
      message: '预约更新成功'
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      error: err.message
    });
  }
});

router.post('/:id/cancel', async (req, res) => {
  try {
    const { user } = req;
    const { id } = req.params;
    const { cancel_reason } = req.body;
    
    const booking = await get('SELECT * FROM bookings WHERE id = ?', [id]);
    if (!booking) {
      return res.status(404).json({
        success: false,
        error: '预约不存在'
      });
    }
    
    if (booking.status === bookingStatus.CANCELLED) {
      return res.status(400).json({
        success: false,
        error: '该预约已被取消'
      });
    }
    
    if (booking.applicant_id !== user.id && user.role !== roles.APPROVER) {
      return res.status(403).json({
        success: false,
        error: '只能取消自己创建的预约，或由审批人取消'
      });
    }
    
    const now = new Date().toISOString().replace('T', ' ').substring(0, 19);
    
    await run(`
      UPDATE bookings 
      SET status = ?, cancel_reason = ?, cancelled_by = ?, cancelled_at = ?, updated_at = ?
      WHERE id = ?
    `, [bookingStatus.CANCELLED, cancel_reason, user.id, now, now, id]);
    
    await logAudit(
      id,
      user.id,
      auditActions.CANCEL,
      `取消预约，原因：${cancel_reason || '未填写'}`,
      getClientIp(req)
    );

    const classroom = await get('SELECT name FROM classrooms WHERE id = ?', [booking.classroom_id]);
    triggerWebhooks(id, 'cancel', {
      classroom_name: classroom ? classroom.name : '',
      new_status: bookingStatus.CANCELLED,
      operator: user.name,
      operator_id: user.id,
      title: booking.title
    }).catch(err => console.error('Webhook 发送失败:', err));
    
    res.json({
      success: true,
      message: '预约取消成功，时段已释放'
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      error: err.message
    });
  }
});

module.exports = router;
