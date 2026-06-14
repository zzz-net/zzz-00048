const path = require('path');

module.exports = {
  port: process.env.PORT || 3000,
  dbPath: path.join(__dirname, 'data', 'classroom_booking.db'),
  booking: {
    minDurationMinutes: 30,
    maxDaysInAdvance: 30,
    allowSameDayBooking: true,
    earliestHour: 8,
    latestHour: 20
  },
  roles: {
    APPLICANT: 'applicant',
    APPROVER: 'approver'
  },
  bookingStatus: {
    PENDING: 'pending',
    APPROVED: 'approved',
    REJECTED: 'rejected',
    CANCELLED: 'cancelled'
  },
  auditActions: {
    CREATE: 'create',
    UPDATE: 'update',
    APPROVE: 'approve',
    REJECT: 'reject',
    CANCEL: 'cancel'
  }
};
