const express = require('express');
const router = express.Router();
const payRegisterController = require('./controllers/payRegisterController');
const { protect, authorize } = require('../authentication/middleware/authMiddleware');
const { applyScopeFilter } = require('../shared/middleware/dataScopeMiddleware');

// All routes require authentication
router.use(protect);

// All routes exclude employee role (only super_admin, sub_admin, hr, hod can access)
router.use((req, res, next) => {
  if (req.user && req.user.role === 'employee') {
    return res.status(403).json({
      success: false,
      error: 'Access denied. Employees cannot access pay register.',
    });
  }
  next();
});

// Apply data scope filter at API boundary for all pay-register endpoints
router.use(applyScopeFilter);

// IMPORTANT: More specific routes must come before parameterized routes
// Bulk upload monthly summary
router.post('/upload-summary/:month', payRegisterController.uploadSummaryBulk);

// Export monthly summary as Excel
router.get('/export-summary/:month', payRegisterController.exportSummaryExcel);
router.get('/export-summary-pdf/:month', payRegisterController.exportSummaryPDF);

// Export manual modifications report
router.get('/export-modifications/:month', payRegisterController.exportModificationsExcel);
router.get('/export-modifications-pdf/:month', payRegisterController.exportModificationsPDF);

// All locked summaries for month (for Sync All modal — not limited to current page)
router.get('/locked-employees/:month', payRegisterController.getLockedSummaryEmployees);

// Get all employees with pay registers for a month (must come before /:employeeId routes)
router.get('/employees/:month', payRegisterController.getEmployeesWithPayRegister);

// Bulk sync all matching employees for a month (attendance once + parallel sync)
router.post('/bulk-sync/:month', payRegisterController.bulkSyncPayRegister);

// Lock/unlock monthly summary for many employees (must come before /:employeeId routes)
router.post('/summary-lock/:month', payRegisterController.setSummaryLock);

// Get pay register for employee and month
router.get('/:employeeId/:month', payRegisterController.getPayRegister);

// Create pay register
router.post('/:employeeId/:month', payRegisterController.createPayRegister);

// Update pay register
router.put('/:employeeId/:month', payRegisterController.updatePayRegister);

// Update single daily record
router.put('/:employeeId/:month/daily/:date', payRegisterController.updateDailyRecord);

// Bulk assign status across a date range for an individual employee
router.put('/:employeeId/:month/daily-range', payRegisterController.bulkAssignDailyRecords);

// Sync pay register from sources
router.post('/:employeeId/:month/sync', payRegisterController.syncPayRegister);

// Get edit history
router.get('/:employeeId/:month/history', payRegisterController.getEditHistory);

module.exports = router;

