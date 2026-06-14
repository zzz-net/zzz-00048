const { parseISO, isValid, isBefore, differenceInMinutes, addDays, startOfDay, getHours } = require('date-fns');
const config = require('../config');

function validateDateTimeFormat(dateStr) {
  const formats = [
    /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/,
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/,
    /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/,
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/
  ];
  
  const matchesFormat = formats.some(regex => regex.test(dateStr));
  if (!matchesFormat) {
    return { valid: false, error: '时间格式错误，请使用 YYYY-MM-DD HH:mm:ss 或 ISO 格式' };
  }
  
  let normalized = dateStr;
  if (dateStr.includes(' ')) {
    normalized = dateStr.replace(' ', 'T');
  }
  if (normalized.length === 16) {
    normalized += ':00';
  }
  
  const date = parseISO(normalized);
  if (!isValid(date)) {
    return { valid: false, error: '无效的日期时间值' };
  }
  
  return { valid: true, date, normalized };
}

function validateBookingTime(startTime, endTime) {
  const startValidation = validateDateTimeFormat(startTime);
  if (!startValidation.valid) {
    return { valid: false, error: `开始时间: ${startValidation.error}` };
  }
  
  const endValidation = validateDateTimeFormat(endTime);
  if (!endValidation.valid) {
    return { valid: false, error: `结束时间: ${endValidation.error}` };
  }
  
  const start = startValidation.date;
  const end = endValidation.date;
  
  if (!isBefore(start, end)) {
    return { valid: false, error: '结束时间必须晚于开始时间' };
  }
  
  const duration = differenceInMinutes(end, start);
  if (duration < config.booking.minDurationMinutes) {
    return { 
      valid: false, 
      error: `预约时长至少 ${config.booking.minDurationMinutes} 分钟` 
    };
  }
  
  const now = new Date();
  if (!config.booking.allowSameDayBooking && isBefore(start, startOfDay(addDays(now, 1)))) {
    return { valid: false, error: '不支持当天预约' };
  }
  
  const maxDate = addDays(now, config.booking.maxDaysInAdvance);
  if (isBefore(maxDate, start)) {
    return { 
      valid: false, 
      error: `只能预约未来 ${config.booking.maxDaysInAdvance} 天内的时段` 
    };
  }
  
  const startHour = getHours(start);
  const endHour = getHours(end);
  if (startHour < config.booking.earliestHour || endHour > config.booking.latestHour) {
    return { 
      valid: false, 
      error: `可预约时间范围为 ${config.booking.earliestHour}:00 - ${config.booking.latestHour}:00` 
    };
  }
  
  return { 
    valid: true, 
    start: startValidation.normalized, 
    end: endValidation.normalized 
  };
}

function validateCapacity(attendeeCount, classroomCapacity) {
  if (attendeeCount <= 0) {
    return { valid: false, error: '参会人数必须大于 0' };
  }
  if (attendeeCount > classroomCapacity) {
    return { 
      valid: false, 
      error: `参会人数(${attendeeCount})超过教室容量(${classroomCapacity})` 
    };
  }
  return { valid: true };
}

function validateEmail(email) {
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  return emailRegex.test(email);
}

module.exports = {
  validateDateTimeFormat,
  validateBookingTime,
  validateCapacity,
  validateEmail
};
