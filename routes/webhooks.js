const express = require('express');
const { run, get, all } = require('../utils/db');
const { requireRole } = require('../middleware/auth');
const { roles } = require('../config');
const { getWebhookLogs, processWebhookLog } = require('../utils/webhook');

const router = express.Router();

router.get('/configs', async (req, res) => {
  try {
    const { is_active, search } = req.query;

    let sql = 'SELECT * FROM webhook_configs WHERE 1=1';
    const params = [];

    if (is_active !== undefined) {
      sql += ' AND is_active = ?';
      params.push(is_active === 'true' ? 1 : 0);
    }

    if (search) {
      sql += ' AND (name LIKE ? OR url LIKE ?)';
      const searchTerm = `%${search}%`;
      params.push(searchTerm, searchTerm);
    }

    sql += ' ORDER BY created_at DESC';

    const configs = await all(sql, params);

    res.json({
      success: true,
      data: configs.map(c => ({ ...c, is_active: !!c.is_active })),
      total: configs.length
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      error: err.message
    });
  }
});

router.get('/configs/:id', async (req, res) => {
  try {
    const { id } = req.params;

    const config = await get('SELECT * FROM webhook_configs WHERE id = ?', [id]);

    if (!config) {
      return res.status(404).json({
        success: false,
        error: 'Webhook 配置不存在'
      });
    }

    config.is_active = !!config.is_active;

    res.json({
      success: true,
      data: config
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      error: err.message
    });
  }
});

router.post('/configs', requireRole(roles.APPROVER), async (req, res) => {
  try {
    const { name, url, is_active = true } = req.body;

    if (!name || !url) {
      return res.status(400).json({
        success: false,
        error: 'name 和 url 为必填项'
      });
    }

    try {
      new URL(url);
    } catch (e) {
      return res.status(400).json({
        success: false,
        error: 'url 格式不正确'
      });
    }

    const existing = await get('SELECT id FROM webhook_configs WHERE url = ?', [url]);
    if (existing) {
      return res.status(409).json({
        success: false,
        error: '该 URL 已存在'
      });
    }

    const result = await run(`
      INSERT INTO webhook_configs (name, url, is_active)
      VALUES (?, ?, ?)
    `, [name, url, is_active ? 1 : 0]);

    res.status(201).json({
      success: true,
      message: 'Webhook 配置创建成功',
      data: { id: result.lastID }
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      error: err.message
    });
  }
});

router.put('/configs/:id', requireRole(roles.APPROVER), async (req, res) => {
  try {
    const { id } = req.params;
    const { name, url, is_active } = req.body;

    const existing = await get('SELECT * FROM webhook_configs WHERE id = ?', [id]);
    if (!existing) {
      return res.status(404).json({
        success: false,
        error: 'Webhook 配置不存在'
      });
    }

    if (url !== undefined) {
      try {
        new URL(url);
      } catch (e) {
        return res.status(400).json({
          success: false,
          error: 'url 格式不正确'
        });
      }

      const urlExists = await get('SELECT id FROM webhook_configs WHERE url = ? AND id != ?', [url, id]);
      if (urlExists) {
        return res.status(409).json({
          success: false,
          error: '该 URL 已存在'
        });
      }
    }

    const updates = [];
    const params = [];

    if (name !== undefined) {
      updates.push('name = ?');
      params.push(name);
    }
    if (url !== undefined) {
      updates.push('url = ?');
      params.push(url);
    }
    if (is_active !== undefined) {
      updates.push('is_active = ?');
      params.push(is_active ? 1 : 0);
    }

    if (updates.length > 0) {
      updates.push('updated_at = CURRENT_TIMESTAMP');
      params.push(id);
      await run(`UPDATE webhook_configs SET ${updates.join(', ')} WHERE id = ?`, params);
    }

    res.json({
      success: true,
      message: 'Webhook 配置更新成功'
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      error: err.message
    });
  }
});

router.delete('/configs/:id', requireRole(roles.APPROVER), async (req, res) => {
  try {
    const { id } = req.params;

    const existing = await get('SELECT * FROM webhook_configs WHERE id = ?', [id]);
    if (!existing) {
      return res.status(404).json({
        success: false,
        error: 'Webhook 配置不存在'
      });
    }

    await run('DELETE FROM webhook_configs WHERE id = ?', [id]);

    res.json({
      success: true,
      message: 'Webhook 配置删除成功'
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      error: err.message
    });
  }
});

router.get('/logs', async (req, res) => {
  try {
    const result = await getWebhookLogs(req.query);

    res.json({
      success: true,
      data: result.data,
      pagination: result.pagination
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      error: err.message
    });
  }
});

router.get('/logs/:id', async (req, res) => {
  try {
    const { id } = req.params;

    const log = await get(`
      SELECT wl.*, wc.name as webhook_name, wc.url as webhook_url
      FROM webhook_logs wl
      LEFT JOIN webhook_configs wc ON wl.webhook_config_id = wc.id
      WHERE wl.id = ?
    `, [id]);

    if (!log) {
      return res.status(404).json({
        success: false,
        error: '日志不存在'
      });
    }

    log.payload = log.payload ? JSON.parse(log.payload) : null;
    if (log.response) {
      try {
        log.response = JSON.parse(log.response);
      } catch (e) {
        // keep as string
      }
    }

    res.json({
      success: true,
      data: log
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      error: err.message
    });
  }
});

router.post('/logs/:id/retry', requireRole(roles.APPROVER), async (req, res) => {
  try {
    const { id } = req.params;

    const log = await get('SELECT * FROM webhook_logs WHERE id = ?', [id]);
    if (!log) {
      return res.status(404).json({
        success: false,
        error: '日志不存在'
      });
    }

    await run(`
      UPDATE webhook_logs 
      SET status = 'pending', retry_count = 0, next_retry_at = datetime('now'), error_message = NULL
      WHERE id = ?
    `, [id]);

    processWebhookLog(id);

    res.json({
      success: true,
      message: '已重新发送'
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      error: err.message
    });
  }
});

module.exports = router;
