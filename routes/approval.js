const express = require('express');
const { run, get } = require('../utils/db');
const { checkConflicts, logAudit, getClientIp } = require('../utils/booking-utils');
const { bookingStatus, roles, auditActions } = require('../config');
const { triggerWebhooks } = require('../utils/webhook');

const router = express.Router();

router.post('/:id/approve', async (req, res) => {
  try {
    const { user } = req;
    const { id } = req.params;
    const { approval_comment } = req.body;
    
    if (user.role !== roles.APPROVER) {
      return res.status(403).json({
        success: false,
        error: '只有审批人可以进行审批操作'
      });
    }
    
    const booking = await get('SELECT * FROM bookings WHERE id = ?', [id]);
    if (!booking) {
      return res.status(404).json({
        success: false,
        error: '预约不存在'
      });
    }
    
    if (booking.applicant_id === user.id) {
      return res.status(403).json({
        success: false,
        error: '不能审批自己创建的预约申请'
      });
    }
    
    if (booking.status !== bookingStatus.PENDING) {
      return res.status(400).json({
        success: false,
        error: `当前状态为 ${booking.status}，只能审批待审批状态的预约`
      });
    }
    
    const conflictResult = await checkConflicts(
      booking.classroom_id,
      booking.start_time,
      booking.end_time,
      id
    );
    
    if (conflictResult.hasConflict) {
      return res.status(409).json({
        success: false,
        error: '审批失败：该时段已存在其他有效预约',
        conflicts: conflictResult.conflicts
      });
    }
    
    const now = new Date().toISOString().replace('T', ' ').substring(0, 19);
    
    await run(`
      UPDATE bookings 
      SET status = ?, approver_id = ?, approval_comment = ?, approved_at = ?, updated_at = ?
      WHERE id = ?
    `, [bookingStatus.APPROVED, user.id, approval_comment, now, now, id]);
    
    await logAudit(
      id,
      user.id,
      auditActions.APPROVE,
      `审批通过，备注：${approval_comment || '无'}`,
      getClientIp(req)
    );

    const classroom = await get('SELECT name FROM classrooms WHERE id = ?', [booking.classroom_id]);
    triggerWebhooks(id, 'approve', {
      classroom_name: classroom ? classroom.name : '',
      new_status: bookingStatus.APPROVED,
      operator: user.name,
      operator_id: user.id,
      title: booking.title
    }).catch(err => console.error('Webhook 发送失败:', err));
    
    res.json({
      success: true,
      message: '预约审批通过，时段已占用'
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      error: err.message
    });
  }
});

router.post('/:id/reject', async (req, res) => {
  try {
    const { user } = req;
    const { id } = req.params;
    const { rejection_reason } = req.body;
    
    if (user.role !== roles.APPROVER) {
      return res.status(403).json({
        success: false,
        error: '只有审批人可以进行审批操作'
      });
    }
    
    const booking = await get('SELECT * FROM bookings WHERE id = ?', [id]);
    if (!booking) {
      return res.status(404).json({
        success: false,
        error: '预约不存在'
      });
    }
    
    if (booking.applicant_id === user.id) {
      return res.status(403).json({
        success: false,
        error: '不能驳回自己创建的预约申请'
      });
    }
    
    if (booking.status !== bookingStatus.PENDING) {
      return res.status(400).json({
        success: false,
        error: `当前状态为 ${booking.status}，只能审批待审批状态的预约`
      });
    }
    
    if (!rejection_reason) {
      return res.status(400).json({
        success: false,
        error: '驳回必须填写驳回原因'
      });
    }
    
    const now = new Date().toISOString().replace('T', ' ').substring(0, 19);
    
    await run(`
      UPDATE bookings 
      SET status = ?, approver_id = ?, rejection_reason = ?, rejected_at = ?, updated_at = ?
      WHERE id = ?
    `, [bookingStatus.REJECTED, user.id, rejection_reason, now, now, id]);
    
    await logAudit(
      id,
      user.id,
      auditActions.REJECT,
      `审批驳回，原因：${rejection_reason}`,
      getClientIp(req)
    );

    const classroom = await get('SELECT name FROM classrooms WHERE id = ?', [booking.classroom_id]);
    triggerWebhooks(id, 'reject', {
      classroom_name: classroom ? classroom.name : '',
      new_status: bookingStatus.REJECTED,
      operator: user.name,
      operator_id: user.id,
      title: booking.title
    }).catch(err => console.error('Webhook 发送失败:', err));
    
    res.json({
      success: true,
      message: '预约已驳回'
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      error: err.message
    });
  }
});

module.exports = router;
