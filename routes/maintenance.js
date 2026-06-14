const express = require('express');
const { run, get, all } = require('../utils/db');
const { requireRole } = require('../middleware/auth');
const { roles } = require('../config');
const { checkMaintenanceConflictsWithBookings, getClientIp } = require('../utils/booking-utils');
const { validateBookingTime } = require('../utils/validators');

const router = express.Router();

router.get('/', async (req, res) => {
  try {
    const { classroom_id, start_time, end_time, date, page = 1, page_size = 20 } = req.query;

    let sql = `
      SELECT mw.*,
             c.name as classroom_name, c.location,
             u.name as created_by_name
      FROM maintenance_windows mw
      JOIN classrooms c ON mw.classroom_id = c.id
      JOIN users u ON mw.created_by = u.id
      WHERE 1=1
    `;
    const params = [];

    if (classroom_id) {
      sql += ' AND mw.classroom_id = ?';
      params.push(classroom_id);
    }

    if (date) {
      sql += ' AND DATE(mw.start_time) = DATE(?)';
      params.push(date);
    }

    if (start_time) {
      sql += ' AND mw.start_time >= ?';
      params.push(start_time);
    }

    if (end_time) {
      sql += ' AND mw.end_time <= ?';
      params.push(end_time);
    }

    const countSql = sql.replace('SELECT mw.*,', 'SELECT COUNT(*) as total,');
    const countResult = await get(countSql, params);
    const total = countResult.total;

    sql += ' ORDER BY mw.start_time DESC LIMIT ? OFFSET ?';
    params.push(parseInt(page_size), (parseInt(page) - 1) * parseInt(page_size));

    const windows = await all(sql, params);

    res.json({
      success: true,
      data: windows,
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

router.get('/:id', async (req, res) => {
  try {
    const { id } = req.params;

    const window = await get(`
      SELECT mw.*,
             c.name as classroom_name, c.location,
             u.name as created_by_name
      FROM maintenance_windows mw
      JOIN classrooms c ON mw.classroom_id = c.id
      JOIN users u ON mw.created_by = u.id
      WHERE mw.id = ?
    `, [id]);

    if (!window) {
      return res.status(404).json({
        success: false,
        error: '维护窗口不存在'
      });
    }

    res.json({
      success: true,
      data: window
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      error: err.message
    });
  }
});

router.post('/', requireRole(roles.APPROVER), async (req, res) => {
  try {
    const { user } = req;
    const { classroom_id, start_time, end_time, reason } = req.body;

    if (!classroom_id || !start_time || !end_time || !reason) {
      return res.status(400).json({
        success: false,
        error: 'classroom_id, start_time, end_time, reason 为必填项'
      });
    }

    const timeValidation = validateBookingTime(start_time, end_time);
    if (!timeValidation.valid) {
      return res.status(400).json({
        success: false,
        error: timeValidation.error
      });
    }

    const classroom = await get('SELECT * FROM classrooms WHERE id = ?', [classroom_id]);
    if (!classroom) {
      return res.status(400).json({
        success: false,
        error: '教室不存在'
      });
    }

    const conflictResult = await checkMaintenanceConflictsWithBookings(
      classroom_id,
      timeValidation.start,
      timeValidation.end
    );

    if (conflictResult.hasConflict) {
      return res.status(409).json({
        success: false,
        error: '该时段存在已通过的预约，无法设置维护窗口',
        conflicts: conflictResult.conflicts,
        message: '请先取消冲突的预约，或调整维护窗口时间'
      });
    }

    const result = await run(`
      INSERT INTO maintenance_windows (classroom_id, start_time, end_time, reason, created_by)
      VALUES (?, ?, ?, ?, ?)
    `, [
      classroom_id,
      timeValidation.start,
      timeValidation.end,
      reason,
      user.id
    ]);

    res.status(201).json({
      success: true,
      message: '维护窗口创建成功',
      data: { id: result.lastID }
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      error: err.message
    });
  }
});

router.put('/:id', requireRole(roles.APPROVER), async (req, res) => {
  try {
    const { user } = req;
    const { id } = req.params;
    const { classroom_id, start_time, end_time, reason } = req.body;

    const existing = await get('SELECT * FROM maintenance_windows WHERE id = ?', [id]);
    if (!existing) {
      return res.status(404).json({
        success: false,
        error: '维护窗口不存在'
      });
    }

    let finalClassroomId = classroom_id || existing.classroom_id;
    let finalStartTime = start_time ? null : existing.start_time;
    let finalEndTime = end_time ? null : existing.end_time;

    if (start_time || end_time) {
      const timeValidation = validateBookingTime(
        start_time || existing.start_time,
        end_time || existing.end_time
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

    if (classroom_id) {
      const classroom = await get('SELECT * FROM classrooms WHERE id = ?', [classroom_id]);
      if (!classroom) {
        return res.status(400).json({
          success: false,
          error: '教室不存在'
        });
      }
    }

    if (classroom_id || start_time || end_time) {
      const conflictResult = await checkMaintenanceConflictsWithBookings(
        finalClassroomId,
        finalStartTime,
        finalEndTime
      );

      if (conflictResult.hasConflict) {
        return res.status(409).json({
          success: false,
          error: '该时段存在已通过的预约，无法更新维护窗口',
          conflicts: conflictResult.conflicts,
          message: '请先取消冲突的预约，或调整维护窗口时间'
        });
      }
    }

    const updates = [];
    const params = [];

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
    if (reason !== undefined) {
      updates.push('reason = ?');
      params.push(reason);
    }

    if (updates.length > 0) {
      updates.push('updated_at = CURRENT_TIMESTAMP');
      params.push(id);
      await run(`UPDATE maintenance_windows SET ${updates.join(', ')} WHERE id = ?`, params);
    }

    res.json({
      success: true,
      message: '维护窗口更新成功'
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      error: err.message
    });
  }
});

router.delete('/:id', requireRole(roles.APPROVER), async (req, res) => {
  try {
    const { id } = req.params;

    const existing = await get('SELECT * FROM maintenance_windows WHERE id = ?', [id]);
    if (!existing) {
      return res.status(404).json({
        success: false,
        error: '维护窗口不存在'
      });
    }

    await run('DELETE FROM maintenance_windows WHERE id = ?', [id]);

    res.json({
      success: true,
      message: '维护窗口删除成功'
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      error: err.message
    });
  }
});

module.exports = router;
