const express = require('express');
const { run, get, all } = require('../utils/db');
const { requireRole } = require('../middleware/auth');
const { roles } = require('../config');

const router = express.Router();

router.get('/', async (req, res) => {
  try {
    const devices = await all('SELECT * FROM devices ORDER BY name');
    res.json({
      success: true,
      data: devices,
      total: devices.length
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
    const device = await get('SELECT * FROM devices WHERE id = ?', [id]);
    
    if (!device) {
      return res.status(404).json({
        success: false,
        error: '设备不存在'
      });
    }
    
    const classrooms = await all(`
      SELECT c.id, c.name, c.location, cd.quantity
      FROM classroom_devices cd
      JOIN classrooms c ON cd.classroom_id = c.id
      WHERE cd.device_id = ?
    `, [id]);
    
    device.classrooms = classrooms;
    
    res.json({
      success: true,
      data: device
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
    const { name, description } = req.body;
    
    if (!name) {
      return res.status(400).json({
        success: false,
        error: '设备名称为必填项'
      });
    }
    
    const existing = await get('SELECT * FROM devices WHERE name = ?', [name]);
    if (existing) {
      return res.status(400).json({
        success: false,
        error: '设备名称已存在'
      });
    }
    
    const result = await run(`
      INSERT INTO devices (name, description) VALUES (?, ?)
    `, [name, description]);
    
    res.status(201).json({
      success: true,
      message: '设备创建成功',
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
    const { id } = req.params;
    const { name, description } = req.body;
    
    const existing = await get('SELECT * FROM devices WHERE id = ?', [id]);
    if (!existing) {
      return res.status(404).json({
        success: false,
        error: '设备不存在'
      });
    }
    
    if (name) {
      const nameConflict = await get(
        'SELECT * FROM devices WHERE name = ? AND id != ?',
        [name, id]
      );
      if (nameConflict) {
        return res.status(400).json({
          success: false,
          error: '设备名称已存在'
        });
      }
    }
    
    const updates = [];
    const params = [];
    
    if (name !== undefined) {
      updates.push('name = ?');
      params.push(name);
    }
    if (description !== undefined) {
      updates.push('description = ?');
      params.push(description);
    }
    
    if (updates.length > 0) {
      params.push(id);
      await run(`UPDATE devices SET ${updates.join(', ')} WHERE id = ?`, params);
    }
    
    res.json({
      success: true,
      message: '设备更新成功'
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
    
    const existing = await get('SELECT * FROM devices WHERE id = ?', [id]);
    if (!existing) {
      return res.status(404).json({
        success: false,
        error: '设备不存在'
      });
    }
    
    const inUse = await get(`
      SELECT COUNT(*) as count FROM classroom_devices WHERE device_id = ?
    `, [id]);
    
    if (inUse.count > 0) {
      return res.status(400).json({
        success: false,
        error: '该设备已被教室使用，无法删除'
      });
    }
    
    await run('DELETE FROM devices WHERE id = ?', [id]);
    
    res.json({
      success: true,
      message: '设备删除成功'
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      error: err.message
    });
  }
});

module.exports = router;
