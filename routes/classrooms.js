const express = require('express');
const { run, get, all } = require('../utils/db');
const { requireRole } = require('../middleware/auth');
const { roles } = require('../config');

const router = express.Router();

router.get('/', async (req, res) => {
  try {
    const { capacity, device_id, is_active, search } = req.query;
    
    let sql = `
      SELECT DISTINCT c.*,
             GROUP_CONCAT(d.name || ':' || cd.quantity, ',') as devices
      FROM classrooms c
      LEFT JOIN classroom_devices cd ON c.id = cd.classroom_id
      LEFT JOIN devices d ON cd.device_id = d.id
      WHERE 1=1
    `;
    const params = [];
    
    if (capacity) {
      sql += ' AND c.capacity >= ?';
      params.push(parseInt(capacity));
    }
    
    if (is_active !== undefined) {
      sql += ' AND c.is_active = ?';
      params.push(is_active === 'true' ? 1 : 0);
    }
    
    if (search) {
      sql += ' AND (c.name LIKE ? OR c.location LIKE ? OR c.description LIKE ?)';
      const searchTerm = `%${search}%`;
      params.push(searchTerm, searchTerm, searchTerm);
    }
    
    if (device_id) {
      sql += ' AND c.id IN (SELECT classroom_id FROM classroom_devices WHERE device_id = ?)';
      params.push(device_id);
    }
    
    sql += ' GROUP BY c.id ORDER BY c.name';
    
    const classrooms = await all(sql, params);
    
    const result = classrooms.map(c => ({
      ...c,
      is_active: !!c.is_active,
      devices: c.devices ? c.devices.split(',').map(d => {
        const [name, quantity] = d.split(':');
        return { name, quantity: parseInt(quantity) };
      }) : []
    }));
    
    res.json({
      success: true,
      data: result,
      total: result.length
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
    
    const classroom = await get(`
      SELECT c.*,
             GROUP_CONCAT(d.name || ':' || cd.quantity, ',') as devices
      FROM classrooms c
      LEFT JOIN classroom_devices cd ON c.id = cd.classroom_id
      LEFT JOIN devices d ON cd.device_id = d.id
      WHERE c.id = ?
      GROUP BY c.id
    `, [id]);
    
    if (!classroom) {
      return res.status(404).json({
        success: false,
        error: '教室不存在'
      });
    }
    
    classroom.is_active = !!classroom.is_active;
    classroom.devices = classroom.devices ? classroom.devices.split(',').map(d => {
      const [name, quantity] = d.split(':');
      return { name, quantity: parseInt(quantity) };
    }) : [];
    
    res.json({
      success: true,
      data: classroom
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
    const { name, capacity, location, description, devices = [] } = req.body;
    
    if (!name || !capacity || !location) {
      return res.status(400).json({
        success: false,
        error: '名称、容量、位置为必填项'
      });
    }
    
    const result = await run(`
      INSERT INTO classrooms (name, capacity, location, description)
      VALUES (?, ?, ?, ?)
    `, [name, capacity, location, description]);
    
    const classroomId = result.lastID;
    
    for (const device of devices) {
      await run(`
        INSERT INTO classroom_devices (classroom_id, device_id, quantity)
        VALUES (?, ?, ?)
      `, [classroomId, device.device_id, device.quantity || 1]);
    }
    
    res.status(201).json({
      success: true,
      message: '教室创建成功',
      data: { id: classroomId }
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
    const { id } = req.params;
    const { name, capacity, location, description, is_active, devices } = req.body;
    
    const existing = await get('SELECT * FROM classrooms WHERE id = ?', [id]);
    if (!existing) {
      return res.status(404).json({
        success: false,
        error: '教室不存在'
      });
    }
    
    const updates = [];
    const params = [];
    
    if (name !== undefined) {
      updates.push('name = ?');
      params.push(name);
    }
    if (capacity !== undefined) {
      updates.push('capacity = ?');
      params.push(capacity);
    }
    if (location !== undefined) {
      updates.push('location = ?');
      params.push(location);
    }
    if (description !== undefined) {
      updates.push('description = ?');
      params.push(description);
    }
    if (is_active !== undefined) {
      updates.push('is_active = ?');
      params.push(is_active ? 1 : 0);
    }
    
    if (updates.length > 0) {
      updates.push('updated_at = CURRENT_TIMESTAMP');
      params.push(id);
      await run(`UPDATE classrooms SET ${updates.join(', ')} WHERE id = ?`, params);
    }
    
    if (devices) {
      await run('DELETE FROM classroom_devices WHERE classroom_id = ?', [id]);
      for (const device of devices) {
        await run(`
          INSERT INTO classroom_devices (classroom_id, device_id, quantity)
          VALUES (?, ?, ?)
        `, [id, device.device_id, device.quantity || 1]);
      }
    }
    
    res.json({
      success: true,
      message: '教室更新成功'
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
    
    const existing = await get('SELECT * FROM classrooms WHERE id = ?', [id]);
    if (!existing) {
      return res.status(404).json({
        success: false,
        error: '教室不存在'
      });
    }
    
    const activeBookings = await get(`
      SELECT COUNT(*) as count FROM bookings 
      WHERE classroom_id = ? AND status IN ('pending', 'approved')
    `, [id]);
    
    if (activeBookings.count > 0) {
      return res.status(400).json({
        success: false,
        error: '该教室有未完成的预约，无法删除'
      });
    }
    
    await run('DELETE FROM classroom_devices WHERE classroom_id = ?', [id]);
    await run('DELETE FROM classrooms WHERE id = ?', [id]);
    
    res.json({
      success: true,
      message: '教室删除成功'
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      error: err.message
    });
  }
});

module.exports = router;
