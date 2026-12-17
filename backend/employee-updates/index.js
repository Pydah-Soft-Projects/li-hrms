const express = require('express');
const router = express.Router();
const employeeUpdateController = require('./controllers/employeeUpdateController');
const { protect } = require('../authentication/middleware/authMiddleware');
const { applyScopeFilter } = require('../shared/middleware/dataScopeMiddleware');

const authorizeProfileApprover = (req, res, next) => {
  const role = req.user?.role;
  const features = Array.isArray(req.user?.featureControl) ? req.user.featureControl : [];
  if (
    ['super_admin', 'sub_admin', 'hr'].includes(role) ||
    features.includes('EMPLOYEES:profile_approval') ||
    features.includes('EMPLOYEES:manage') ||
    features.includes('EMPLOYEES:verify') ||
    features.includes('EMPLOYEES:edit')
  ) {
    return next();
  }
  return res.status(403).json({
    success: false,
    message: 'You are not authorized to access profile approval requests',
  });
};

// All routes require authentication
router.use(protect);

// Employee routes
router.post('/', employeeUpdateController.createRequest);
router.get('/my', employeeUpdateController.getMyRequests);

// Approver routes (Superadmin, Sub-admin, HR, or users with profile approval / employee manage permission)
router.get('/', authorizeProfileApprover, applyScopeFilter, employeeUpdateController.getRequests);
router.put('/:id/approve', authorizeProfileApprover, applyScopeFilter, employeeUpdateController.approveRequest);
router.put('/:id/reject', authorizeProfileApprover, applyScopeFilter, employeeUpdateController.rejectRequest);

module.exports = router;
