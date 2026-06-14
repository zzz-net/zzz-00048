const { get } = require('../utils/db');

async function authenticate(req, res, next) {
  const userId = req.headers['x-user-id'];
  
  if (!userId) {
    return res.status(401).json({
      error: '未提供用户认证信息',
      message: '请在请求头中设置 X-User-Id'
    });
  }
  
  try {
    const user = await get('SELECT * FROM users WHERE id = ?', [userId]);
    
    if (!user) {
      return res.status(401).json({
        error: '用户不存在',
        message: '请检查 X-User-Id 是否正确'
      });
    }
    
    req.user = user;
    next();
  } catch (err) {
    res.status(500).json({
      error: '认证失败',
      message: err.message
    });
  }
}

function requireRole(role) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ error: '未认证' });
    }
    
    if (req.user.role !== role) {
      return res.status(403).json({
        error: '权限不足',
        message: `需要 ${role} 角色权限`
      });
    }
    
    next();
  };
}

module.exports = {
  authenticate,
  requireRole
};
