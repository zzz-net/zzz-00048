const https = require('https');
const http = require('http');
const { URL } = require('url');
const { run, get, all } = require('./db');

const RETRY_INTERVALS = [2000, 4000, 8000];

function sendHttpRequest(url, payload) {
  return new Promise((resolve, reject) => {
    try {
      const parsedUrl = new URL(url);
      const data = JSON.stringify(payload);
      
      const transport = parsedUrl.protocol === 'https:' ? https : http;
      
      const options = {
        hostname: parsedUrl.hostname,
        port: parsedUrl.port || (parsedUrl.protocol === 'https:' ? 443 : 80),
        path: parsedUrl.pathname + parsedUrl.search,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(data)
        },
        timeout: 5000
      };
      
      const req = transport.request(options, (res) => {
        let responseData = '';
        res.on('data', (chunk) => {
          responseData += chunk;
        });
        res.on('end', () => {
          resolve({
            statusCode: res.statusCode,
            headers: res.headers,
            body: responseData
          });
        });
      });
      
      req.on('error', (err) => {
        reject(err);
      });
      
      req.on('timeout', () => {
        req.destroy();
        reject(new Error('请求超时'));
      });
      
      req.write(data);
      req.end();
    } catch (err) {
      reject(err);
    }
  });
}

async function getActiveWebhooks() {
  return all('SELECT * FROM webhook_configs WHERE is_active = 1');
}

async function createWebhookLog(webhookConfigId, bookingId, eventType, payload) {
  const result = await run(`
    INSERT INTO webhook_logs 
      (webhook_config_id, booking_id, event_type, payload, status, next_retry_at)
    VALUES (?, ?, ?, ?, 'pending', datetime('now'))
  `, [webhookConfigId, bookingId, eventType, JSON.stringify(payload)]);
  
  return result.lastID;
}

async function updateWebhookLog(logId, status, response = null, errorMessage = null) {
  const updates = [];
  const params = [];
  
  updates.push('status = ?');
  params.push(status);
  
  if (response !== null && response !== undefined) {
    updates.push('response = ?');
    params.push(typeof response === 'object' ? JSON.stringify(response) : String(response));
  }
  
  if (errorMessage) {
    updates.push('error_message = ?');
    params.push(errorMessage);
  }
  
  updates.push('last_attempt_at = datetime(\'now\')');
  
  params.push(logId);
  
  await run(`UPDATE webhook_logs SET ${updates.join(', ')} WHERE id = ?`, params);
}

async function incrementRetry(logId) {
  const log = await get('SELECT * FROM webhook_logs WHERE id = ?', [logId]);
  if (!log) return null;
  
  const newRetryCount = log.retry_count + 1;
  
  if (newRetryCount > log.max_retries) {
    await run(`
      UPDATE webhook_logs 
      SET status = 'failed', retry_count = ?, last_attempt_at = datetime('now'), error_message = ?
      WHERE id = ?
    `, [newRetryCount, '已达到最大重试次数', logId]);
    return false;
  }

  const nextInterval = RETRY_INTERVALS[newRetryCount - 1] || 8000;
  const nextRetryAt = new Date(Date.now() + nextInterval).toISOString().replace('T', ' ').substring(0, 19);
  
  await run(`
    UPDATE webhook_logs 
    SET retry_count = ?, next_retry_at = ?, last_attempt_at = datetime('now')
    WHERE id = ?
  `, [newRetryCount, nextRetryAt, logId]);
  
  return true;
}

async function processWebhookLog(logId) {
  const log = await get('SELECT wl.*, wc.url FROM webhook_logs wl LEFT JOIN webhook_configs wc ON wl.webhook_config_id = wc.id WHERE wl.id = ?', [logId]);
  if (!log || !log.url) return false;
  
  let payload;
  try {
    payload = JSON.parse(log.payload);
  } catch (e) {
    await updateWebhookLog(logId, 'failed', null, 'payload 解析失败: ' + e.message);
    return false;
  }
  
  try {
    const response = await sendHttpRequest(log.url, payload);
    
    if (response.statusCode >= 200 && response.statusCode < 300) {
      await updateWebhookLog(logId, 'success', response);
      return true;
    } else {
      await updateWebhookLog(logId, 'pending', response, `HTTP ${response.statusCode}`);
      const canRetry = await incrementRetry(logId);
      if (canRetry) {
        scheduleRetry(logId);
      }
      return false;
    }
  } catch (err) {
    await updateWebhookLog(logId, 'pending', null, err.message);
    const canRetry = await incrementRetry(logId);
    if (canRetry) {
      scheduleRetry(logId);
    }
    return false;
  }
}

const retryTimers = {};

function scheduleRetry(logId) {
  if (retryTimers[logId]) {
    clearTimeout(retryTimers[logId]);
  }
  
  (async () => {
    const log = await get('SELECT * FROM webhook_logs WHERE id = ?', [logId]);
    if (!log || log.status === 'success' || log.status === 'failed') {
      delete retryTimers[logId];
      return;
    }
    
    const now = Date.now();
    const nextRetry = new Date(log.next_retry_at.replace(' ', 'T')).getTime();
    const delay = Math.max(100, nextRetry - now);
    
    retryTimers[logId] = setTimeout(async () => {
      const currentLog = await get('SELECT * FROM webhook_logs WHERE id = ?', [logId]);
      if (!currentLog || currentLog.status === 'success' || currentLog.status === 'failed') {
        delete retryTimers[logId];
        return;
      }
      await processWebhookLog(logId);
      delete retryTimers[logId];
    }, delay);
  })();
}

async function triggerWebhooks(bookingId, eventType, data) {
  const webhooks = await getActiveWebhooks();
  
  if (webhooks.length === 0) {
    return { sent: 0, webhooks: [] };
  }
  
  const results = [];
  
  for (const webhook of webhooks) {
    const payload = {
      booking_id: bookingId,
      classroom_name: data.classroom_name,
      new_status: data.new_status,
      operator: data.operator,
      operator_id: data.operator_id,
      timestamp: data.timestamp || new Date().toISOString(),
      event_type: eventType,
      title: data.title || ''
    };
    
    const logId = await createWebhookLog(webhook.id, bookingId, eventType, payload);
    
    processWebhookLog(logId);
    
    results.push({
      webhook_id: webhook.id,
      webhook_name: webhook.name,
      webhook_url: webhook.url,
      log_id: logId
    });
  }
  
  return { sent: webhooks.length, webhooks: results };
}

async function getWebhookLogs(filters = {}) {
  const { booking_id, status, event_type, webhook_config_id, page = 1, page_size = 20 } = filters;
  
  let sql = `
    SELECT wl.*, wc.name as webhook_name, wc.url as webhook_url
    FROM webhook_logs wl
    LEFT JOIN webhook_configs wc ON wl.webhook_config_id = wc.id
    WHERE 1=1
  `;
  const params = [];
  
  if (booking_id) {
    sql += ' AND wl.booking_id = ?';
    params.push(booking_id);
  }
  
  if (status) {
    sql += ' AND wl.status = ?';
    params.push(status);
  }
  
  if (event_type) {
    sql += ' AND wl.event_type = ?';
    params.push(event_type);
  }
  
  if (webhook_config_id) {
    sql += ' AND wl.webhook_config_id = ?';
    params.push(webhook_config_id);
  }
  
  const countSql = sql.replace('SELECT wl.*,', 'SELECT COUNT(*) as total,');
  const countResult = await get(countSql, params);
  const total = countResult.total;
  
  sql += ' ORDER BY wl.created_at DESC LIMIT ? OFFSET ?';
  params.push(parseInt(page_size), (parseInt(page) - 1) * parseInt(page_size));
  
  const logs = await all(sql, params);
  
  return {
    data: logs.map(log => ({
      ...log,
      payload: log.payload ? JSON.parse(log.payload) : null,
      response: log.response ? (() => {
        try { return JSON.parse(log.response); } catch (e) { return log.response; }
      })() : null
    })),
    pagination: {
      page: parseInt(page),
      page_size: parseInt(page_size),
      total,
      total_pages: Math.ceil(total / parseInt(page_size))
    }
  };
}

module.exports = {
  triggerWebhooks,
  getWebhookLogs,
  processWebhookLog,
  sendHttpRequest,
  RETRY_INTERVALS
};
