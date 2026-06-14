const express = require('express');
const { run, get, all } = require('../utils/db');
const { validateEmail } = require('../utils/validators');

const router = express.Router();

router.get('/', async (req, res) => {
  try {
    const { role, department } = req.query;
    
    let sql = 'SELECT * FROM users WHERE 1=1';
    const params = [];
    
    if (role) {
      sql += ' AND role = ?';
      params.push(role);
    }
    
    if (department) {
      sql += ' AND department LIKE ?';
      params.push(`%${department}%`);
    }
    
    sql += ' ORDER BY name';
    
    const users = await all(sql, params);
    
    res.json({
      success: true,
      data: users,
      total: users.length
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
    const user = await get('SELECT * FROM users WHERE id = ?', [id]);
    
    if (!user) {
      return res.status(404).json({
        success: false,
        error: '用户不存在'
      });
    }
    
    res.json({
      success: true,
      data: user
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
    const { name, email, role, department } = req.body;
    
    if (!name || !email || !role) {
      return res.status(400).json({
        success: false,
        error: '姓名、邮箱、角色为必填项'
      });
    }
    
    if (!['applicant', 'approver'].includes(role)) {
      return res.status(400).json({
        success: false,
        error: '角色必须是 applicant 或 approver'
      });
    }
    
    if (!validateEmail(email)) {
      return res.status(400).json({
        success: false,
        error: '邮箱格式不正确'
      });
    }
    
    const existing = await get('SELECT * FROM users WHERE email = ?', [email]);
    if (existing) {
      return res.status(400).json({
        success: false,
        error: '邮箱已被使用'
      });
    }
    
    const result = await run(`
      INSERT INTO users (name, email, role, department)
      VALUES (?, ?, ?, ?)
    `, [name, email, role, department]);
    
    res.status(201).json({
      success: true,
      message: '用户创建成功',
      data: { id: result.lastID }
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
    const { id } = req.params;
    const { name, email, role, department } = req.body;
    
    const existing = await get('SELECT * FROM users WHERE id = ?', [id]);
    if (!existing) {
      return res.status(404).json({
        success: false,
        error: '用户不存在'
      });
    }
    
    if (role && !['applicant', 'approver'].includes(role)) {
      return res.status(400).json({
        success: false,
        error: '角色必须是 applicant 或 approver'
      });
    }
    
    if (email && !validateEmail(email)) {
      return res.status(400).json({
        success: false,
        error: '邮箱格式不正确'
      });
    }
    
    if (email) {
      const emailConflict = await get(
        'SELECT * FROM users WHERE email = ? AND id != ?',
        [email, id]
      );
      if (emailConflict) {
        return res.status(400).json({
          success: false,
          error: '邮箱已被使用'
        });
      }
    }
    
    const updates = [];
    const params = [];
    
    if (name !== undefined) {
      updates.push('name = ?');
      params.push(name);
    }
    if (email !== undefined) {
      updates.push('email = ?');
      params.push(email);
    }
    if (role !== undefined) {
      updates.push('role = ?');
      params.push(role);
    }
    if (department !== undefined) {
      updates.push('department = ?');
      params.push(department);
    }
    
    if (updates.length > 0) {
      params.push(id);
      await run(`UPDATE users SET ${updates.join(', ')} WHERE id = ?`, params);
    }
    
    res.json({
      success: true,
      message: '用户更新成功'
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      error: err.message
    });
  }
});

router.delete('/:id', async (req, res) => {
  try {
    const { id } = req.params;
    
    const existing = await get('SELECT * FROM users WHERE id = ?', [id]);
    if (!existing) {
      return res.status(404).json({
        success: false,
        error: '用户不存在'
      });
    }
    
    const hasBookings = await get(`
      SELECT COUNT(*) as count FROM bookings 
      WHERE applicant_id = ? OR approver_id = ? OR cancelled_by = ?
    `, [id, id, id]);
    
    if (hasBookings.count > 0) {
      return res.status(400).json({
        success: false,
        error: '该用户有关联的预约记录，无法删除'
      });
    }
    
    await run('DELETE FROM users WHERE id = ?', [id]);
    
    res.json({
      success: true,
      message: '用户删除成功'
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      error: err.message
    });
  }
});

module.exports = router;
