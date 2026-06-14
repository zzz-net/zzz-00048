const { all, run } = require('./db');
const { bookingStatus } = require('../config');

async function checkConflicts(classroomId, startTime, endTime, excludeBookingId = null) {
  const sql = `
    SELECT b.id, b.title, b.start_time, b.end_time, b.status,
           c.name as classroom_name, u.name as applicant_name
    FROM bookings b
    JOIN classrooms c ON b.classroom_id = c.id
    JOIN users u ON b.applicant_id = u.id
    WHERE b.classroom_id = ?
      AND b.status IN (?, ?)
      AND b.start_time < ?
      AND b.end_time > ?
      ${excludeBookingId ? 'AND b.id != ?' : ''}
  `;
  
  const params = [
    classroomId,
    bookingStatus.PENDING,
    bookingStatus.APPROVED,
    endTime,
    startTime
  ];
  
  if (excludeBookingId) {
    params.push(excludeBookingId);
  }
  
  const bookingConflicts = await all(sql, params);

  const maintenanceSql = `
    SELECT mw.id, mw.start_time, mw.end_time, mw.reason,
           c.name as classroom_name, u.name as created_by_name
    FROM maintenance_windows mw
    JOIN classrooms c ON mw.classroom_id = c.id
    JOIN users u ON mw.created_by = u.id
    WHERE mw.classroom_id = ?
      AND mw.start_time < ?
      AND mw.end_time > ?
  `;
  
  const maintenanceConflicts = await all(maintenanceSql, [classroomId, endTime, startTime]);
  
  const allConflicts = [
    ...bookingConflicts.map(c => ({
      type: 'booking',
      booking_id: c.id,
      title: c.title,
      start_time: c.start_time,
      end_time: c.end_time,
      status: c.status,
      classroom_name: c.classroom_name,
      applicant_name: c.applicant_name
    })),
    ...maintenanceConflicts.map(m => ({
      type: 'maintenance',
      maintenance_id: m.id,
      reason: m.reason,
      start_time: m.start_time,
      end_time: m.end_time,
      classroom_name: m.classroom_name,
      created_by_name: m.created_by_name
    }))
  ];
  
  return {
    hasConflict: allConflicts.length > 0,
    hasBookingConflict: bookingConflicts.length > 0,
    hasMaintenanceConflict: maintenanceConflicts.length > 0,
    conflicts: allConflicts
  };
}

async function checkMaintenanceConflictsWithBookings(classroomId, startTime, endTime, excludeMaintenanceId = null) {
  const sql = `
    SELECT b.id, b.title, b.start_time, b.end_time, b.status,
           c.name as classroom_name, u.name as applicant_name
    FROM bookings b
    JOIN classrooms c ON b.classroom_id = c.id
    JOIN users u ON b.applicant_id = u.id
    WHERE b.classroom_id = ?
      AND b.status = ?
      AND b.start_time < ?
      AND b.end_time > ?
      ${excludeMaintenanceId ? 'AND b.id != ?' : ''}
  `;
  
  const params = [
    classroomId,
    bookingStatus.APPROVED,
    endTime,
    startTime
  ];
  
  if (excludeMaintenanceId) {
    params.push(excludeMaintenanceId);
  }
  
  const conflicts = await all(sql, params);
  
  return {
    hasConflict: conflicts.length > 0,
    conflicts: conflicts.map(c => ({
      booking_id: c.id,
      title: c.title,
      start_time: c.start_time,
      end_time: c.end_time,
      status: c.status,
      classroom_name: c.classroom_name,
      applicant_name: c.applicant_name
    }))
  };
}

async function logAudit(bookingId, userId, action, details, ipAddress = null) {
  const sql = `
    INSERT INTO audit_logs (booking_id, user_id, action, details, ip_address)
    VALUES (?, ?, ?, ?, ?)
  `;
  
  return run(sql, [bookingId, userId, action, details, ipAddress]);
}

function getClientIp(req) {
  const forwarded = req.headers['x-forwarded-for'];
  if (forwarded) {
    return forwarded.split(',')[0].trim();
  }
  return req.ip || req.connection.remoteAddress;
}

module.exports = {
  checkConflicts,
  checkMaintenanceConflictsWithBookings,
  logAudit,
  getClientIp
};
