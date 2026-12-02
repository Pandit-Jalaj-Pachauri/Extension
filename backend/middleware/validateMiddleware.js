const AppError = require('../utils/AppError');

function requireFields(fields) {
  return (req, res, next) => {
    const missing = [];
    for (const field of fields) {
      const value = req.body ? req.body[field] : undefined;
      if (value === undefined || value === null || value === '') {
        missing.push(field);
      }
    }
    if (missing.length > 0) {
      return next(
        new AppError(
          `Missing required field(s): ${missing.join(', ')}`,
          400,
          'VALIDATION_ERROR',
          { missing }
        )
      );
    }
    return next();
  };
}

module.exports = {
  requireFields
};
