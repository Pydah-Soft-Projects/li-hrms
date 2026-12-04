const PDFDocument = require('pdfkit');
const PayrollBatchService = require('../services/payrollBatchService');
const PayrollBatch = require('../model/PayrollBatch');
const PayrollSalaryHoldHistory = require('../model/PayrollSalaryHoldHistory');
const { setPayrollRecordsSalaryHold } = require('../../shared/utils/salaryHoldUtils');

/**
 * @desc    Create payroll batch for department(s)
 * @route   POST /api/payroll-batch/calculate
 * @access  Private (SuperAdmin, HR)
 */
/**
 * @desc    Create payroll batch for department(s)
 * @route   POST /api/payroll-batch/calculate
 * @access  Private (SuperAdmin, HR)
 */
exports.calculatePayrollBatch = async (req, res) => {
    try {
        const { departmentId, divisionId, month, calculateAll } = req.body;

        if (!month) {
            return res.status(400).json({
                success: false,
                message: 'Month is required'
            });
        }

        const userId = req.user._id || req.user.userId || req.user.id;
        const batches = [];
        const errors = [];

        if (calculateAll) {
            // Calculate for all Valid (Division, Department) pairs
            const Department = require('../../departments/model/Department');
            // Fetch depts and populate their divisions
            const departments = await Department.find({ is_active: true });

            for (const dept of departments) {
                // If department is not linked to any division, skip or log warning?
                // Per strict rules, we need a division.
                if (!dept.divisions || dept.divisions.length === 0) {
                    console.warn(`Department ${dept.name} has no linked divisions. Skipping payroll batch.`);
                    continue;
                }

                for (const divId of dept.divisions) {
                    try {
                        const batch = await PayrollBatchService.createBatch(dept._id, divId, month, userId);
                        batches.push(batch);
                    } catch (error) {
                        // Ignore "already exists" for bulk, log others
                        if (!error.message.includes('already exists')) {
                            console.error(`Error creating batch for Dept ${dept.name} in Div ${divId}:`, error.message);
                            errors.push({ department: dept.name, division: divId, error: error.message });
                        }
                    }
                }
            }
        } else if (departmentId) {
            // specific department
            let targetDivId = divisionId;

            if (!targetDivId) {
                const Department = require('../../departments/model/Department');
                const dept = await Department.findById(departmentId);

                if (dept && dept.divisions && dept.divisions.length === 1) {
                    targetDivId = dept.divisions[0]; // Auto-infer if only one
                } else if (dept && dept.divisions && dept.divisions.length > 1) {
                    return res.status(400).json({
                        success: false,
                        message: 'Department belongs to multiple Divisions. Please specify divisionId.'
                    });
                } else {
                    return res.status(400).json({
                        success: false,
                        message: 'Department is not linked to any Division. Cannot create batch.'
                    });
                }
            }

            try {
                const batch = await PayrollBatchService.createBatch(departmentId, targetDivId, month, userId);
                batches.push(batch);
            } catch (err) {
                throw err;
            }

        } else {
            return res.status(400).json({
                success: false,
                message: 'Either departmentId or calculateAll must be provided'
            });
        }

        res.status(201).json({
            success: true,
            message: `Created ${batches.length} payroll batch(es)`,
            data: batches,
            errors: errors.length > 0 ? errors : undefined
        });
    } catch (error) {
        console.error('Error calculating payroll batch:', error);
        res.status(500).json({
            success: false,
            message: error.message || 'Error calculating payroll batch'
        });
    }
};

/**
 * @desc    Get all payroll batches with filters
 * @route   GET /api/payroll-batch
 * @access  Private
 */
exports.getPayrollBatches = async (req, res) => {
    try {
        const { month, departmentId, divisionId, status, page = 1, limit = 20 } = req.query;

        const parseMultiIds = (raw) => {
            if (!raw || raw === 'all') return [];
            const parts = Array.isArray(raw) ? raw : String(raw).split(',');
            return parts.map((v) => String(v || '').trim()).filter((v) => v && v !== 'all');
        };
        const query = {};
        if (month) query.month = month;
        const deptIds = parseMultiIds(departmentId);
        if (deptIds.length === 1) query.department = deptIds[0];
        else if (deptIds.length > 1) query.department = { $in: deptIds };
        const divIds = parseMultiIds(divisionId);
        if (divIds.length === 1) query.division = divIds[0];
        else if (divIds.length > 1) query.division = { $in: divIds };
        if (status) query.status = status;

        // Apply Scope Filter from Middleware if present
        if (req.scopeFilter) {
            Object.assign(query, req.scopeFilter);
        }

        const skip = (parseInt(page) - 1) * parseInt(limit);

        const batches = await PayrollBatch.find(query)
            .populate('department', 'name code')
            .populate('division', 'name code') // Populate Division
            .populate('createdBy', 'name email')
            .sort({ createdAt: -1 })
            .skip(skip)
            .limit(parseInt(limit));

        const total = await PayrollBatch.countDocuments(query);

        res.status(200).json({
            success: true,
            count: total,
            total,
            page: parseInt(page),
            pages: Math.ceil(total / parseInt(limit)),
            data: batches
        });
    } catch (error) {
        console.error('Error fetching payroll batches:', error);
        res.status(500).json({
            success: false,
            message: error.message || 'Error fetching payroll batches'
        });
    }
};

/**
 * @desc    Get single payroll batch details
 * @route   GET /api/payroll-batch/:id
 * @access  Private
 */
exports.getPayrollBatch = async (req, res) => {
    try {
        const batch = await PayrollBatchService.getBatchDetails(req.params.id);

        if (!batch) {
            return res.status(404).json({
                success: false,
                message: 'Payroll batch not found'
            });
        }

        res.status(200).json({
            success: true,
            data: batch
        });
    } catch (error) {
        console.error('Error fetching payroll batch:', error);
        res.status(500).json({
            success: false,
            message: error.message || 'Error fetching payroll batch'
        });
    }
};

/**
 * @desc    Get employee payrolls in batch
 * @route   GET /api/payroll-batch/:id/employees
 * @access  Private
 */
exports.getBatchEmployeePayrolls = async (req, res) => {
    try {
        const batch = await PayrollBatch.findById(req.params.id)
            .populate({
                path: 'employeePayrolls',
                populate: {
                    path: 'employeeId',
                    select: 'emp_no employee_name department_id designation_id division_id profilePhoto location bank_account_no pf_number esi_number salaryStatus qualificationStatus salaryOnHold salaryHoldReason',
                    populate: [
                        { path: 'department_id', select: 'name' },
                        { path: 'designation_id', select: 'name' }
                    ]
                }
            });

        if (!batch) {
            return res.status(404).json({
                success: false,
                message: 'Payroll batch not found'
            });
        }

        const { filterPayrollRecordsExcludingSalaryPending } = require('../../shared/utils/salaryPendingUtils');
        const { filterPayrollRecordsExcludingSalaryHeld } = require('../../shared/utils/salaryHoldUtils');
        let visiblePayrolls = filterPayrollRecordsExcludingSalaryPending(batch.employeePayrolls || []);
        visiblePayrolls = filterPayrollRecordsExcludingSalaryHeld(visiblePayrolls);

        res.status(200).json({
            success: true,
            count: visiblePayrolls.length,
            data: visiblePayrolls
        });
    } catch (error) {
        console.error('Error fetching batch employee payrolls:', error);
        res.status(500).json({
            success: false,
            message: error.message || 'Error fetching employee payrolls'
        });
    }
};

exports.holdBatchSalary = async (req, res) => {
    try {
        const batch = await PayrollBatch.findById(req.params.id);
        if (!batch) {
            return res.status(404).json({ success: false, message: 'Payroll batch not found' });
        }

        const { payrollRecordIds, reason } = req.body || {};
        const ids = Array.isArray(payrollRecordIds) ? payrollRecordIds.filter(Boolean) : [];
        if (!ids.length) {
            return res.status(400).json({ success: false, message: 'Select at least one employee payroll row' });
        }
        const trimmedReason = String(reason || '').trim();
        if (!trimmedReason) {
            return res.status(400).json({ success: false, message: 'Hold reason is required' });
        }

        const result = await setPayrollRecordsSalaryHold({
            payrollRecordIds: ids,
            hold: true,
            reason: trimmedReason,
            userId: req.user?._id || req.user?.id || null,
            batchId: batch._id,
        });

        res.status(200).json({ success: true, message: 'Salary hold applied', data: result });
    } catch (error) {
        console.error('Error holding batch salaries:', error);
        res.status(500).json({ success: false, message: error.message || 'Failed to hold salary' });
    }
};

exports.releaseBatchSalary = async (req, res) => {
    try {
        const batch = await PayrollBatch.findById(req.params.id);
        if (!batch) {
            return res.status(404).json({ success: false, message: 'Payroll batch not found' });
        }

        const { payrollRecordIds } = req.body || {};
        const ids = Array.isArray(payrollRecordIds) ? payrollRecordIds.filter(Boolean) : [];
        if (!ids.length) {
            return res.status(400).json({ success: false, message: 'Select at least one employee payroll row' });
        }

        const result = await setPayrollRecordsSalaryHold({
            payrollRecordIds: ids,
            hold: false,
            reason: '',
            userId: req.user?._id || req.user?.id || null,
            batchId: batch._id,
        });

        res.status(200).json({ success: true, message: 'Salary hold released', data: result });
    } catch (error) {
        console.error('Error releasing batch salaries:', error);
        res.status(500).json({ success: false, message: error.message || 'Failed to release salary hold' });
    }
};

exports.getBatchSalaryHoldHistory = async (req, res) => {
    try {
        const batch = await PayrollBatch.findById(req.params.id);
        if (!batch) {
            return res.status(404).json({ success: false, message: 'Payroll batch not found' });
        }

        const payrollRecordIds = (batch.employeePayrolls || []).map((item) => item?.toString?.() || item);
        const history = await PayrollSalaryHoldHistory.find({
            payrollRecordId: { $in: payrollRecordIds.filter(Boolean) },
        })
            .populate('performedBy', 'name email')
            .sort({ performedAt: -1 })
            .lean();

        res.status(200).json({ success: true, data: history });
    } catch (error) {
        console.error('Error fetching batch salary hold history:', error);
        res.status(500).json({ success: false, message: error.message || 'Failed to load history' });
    }
};

exports.exportBatchHeldSalaryPdf = async (req, res) => {
    try {
        const batch = await PayrollBatch.findById(req.params.id);
        if (!batch) {
            return res.status(404).json({ success: false, message: 'Payroll batch not found' });
        }

        const PayrollRecord = require('../model/PayrollRecord');
        const payrollRecords = await PayrollRecord.find({ _id: { $in: batch.employeePayrolls || [] }, salaryOnHold: true })
            .populate({ path: 'employeeId', select: 'emp_no employee_name' })
            .sort({ emp_no: 1 })
            .lean();

        const doc = new PDFDocument({ margin: 36 });
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `attachment; filename="salary-hold-list-${batch.batchNumber || batch._id}.pdf"`);
        doc.pipe(res);

        doc.fontSize(18).text(`Salary Hold Report - ${batch.batchNumber || batch._id}`, { align: 'left' });
        doc.moveDown(0.5);
        doc.fontSize(10).text(`Month: ${batch.month || ''}`);
        doc.moveDown(0.6);
        doc.fontSize(11).text('Employee Code | Employee Name | Reason | Held At');
        doc.moveDown(0.4);
        doc.fontSize(10);
        if (!payrollRecords.length) {
            doc.text('No salary-held employees found for this batch.');
        } else {
            payrollRecords.forEach((record) => {
                const line = `${record.emp_no || ''} | ${record.employeeId?.employee_name || record.employeeId?.emp_no || 'Unknown'} | ${record.salaryHoldReason || '—'} | ${record.salaryHeldAt ? new Date(record.salaryHeldAt).toLocaleString() : '—'}`;
                doc.text(line, { width: 500, lineGap: 2 });
                doc.moveDown(0.2);
            });
        }
        doc.end();
    } catch (error) {
        console.error('Error exporting batch held salary PDF:', error);
        res.status(500).json({ success: false, message: error.message || 'Failed to export PDF' });
    }
};

/**
 * @desc    Approve payroll batch
 * @route   PUT /api/payroll-batch/:id/approve
 * @access  Private (SuperAdmin, HR)
 */
exports.approveBatch = async (req, res) => {
    try {
        const { reason, proceedAnyway } = req.body;
        const userId = req.user._id || req.user.userId || req.user.id;

        const batch = await PayrollBatchService.changeStatus(
            req.params.id,
            'approved',
            userId,
            reason,
            { proceedAnyway: Boolean(proceedAnyway) }
        );

        const excluded = batch?.validationStatus?.excludedEmployeeCount || 0;
        const message =
            excluded > 0
                ? `Batch approved for ${batch.totalEmployees} employee(s). ${excluded} employee(s) excluded (payroll not calculated).`
                : 'Payroll batch approved successfully';

        res.status(200).json({
            success: true,
            message,
            data: batch
        });
    } catch (error) {
        console.error('Error approving batch:', error);
        const payload = {
            success: false,
            message: error.message || 'Error approving batch',
        };
        if (error.code === 'MISSING_PAYROLL' && error.missingEmployees) {
            payload.missingEmployees = error.missingEmployees;
        }
        if (error.code === 'SALARY_PENDING' && error.salaryPendingEmployees) {
            payload.salaryPendingEmployees = error.salaryPendingEmployees;
        }
        res.status(400).json(payload);
    }
};

/**
 * @desc    Freeze payroll batch
 * @route   PUT /api/payroll-batch/:id/freeze
 * @access  Private (SuperAdmin)
 */
exports.freezeBatch = async (req, res) => {
    try {
        const { reason } = req.body;
        const userId = req.user._id || req.user.userId || req.user.id;

        const batch = await PayrollBatchService.changeStatus(
            req.params.id,
            'freeze',
            userId,
            reason
        );

        res.status(200).json({
            success: true,
            message: 'Payroll batch frozen successfully',
            data: batch
        });
    } catch (error) {
        console.error('Error freezing batch:', error);
        res.status(400).json({
            success: false,
            message: error.message || 'Error freezing batch'
        });
    }
};

/**
 * @desc    Complete payroll batch
 * @route   PUT /api/payroll-batch/:id/complete
 * @access  Private (SuperAdmin)
 */
exports.completeBatch = async (req, res) => {
    try {
        const { reason } = req.body;
        const userId = req.user._id || req.user.userId || req.user.id;

        const batch = await PayrollBatchService.changeStatus(
            req.params.id,
            'complete',
            userId,
            reason
        );

        res.status(200).json({
            success: true,
            message: 'Payroll batch completed successfully',
            data: batch
        });
    } catch (error) {
        console.error('Error completing batch:', error);
        res.status(400).json({
            success: false,
            message: error.message || 'Error completing batch'
        });
    }
};

/**
 * @desc    Request recalculation permission
 * @route   POST /api/payroll-batch/:id/request-recalculation
 * @access  Private
 */
exports.requestRecalculation = async (req, res) => {
    try {
        const { reason } = req.body;
        const userId = req.user._id || req.user.userId || req.user.id;

        if (!reason) {
            return res.status(400).json({
                success: false,
                message: 'Reason is required'
            });
        }

        const batch = await PayrollBatchService.requestRecalculationPermission(
            req.params.id,
            userId,
            reason
        );

        res.status(200).json({
            success: true,
            message: 'Recalculation permission requested',
            data: batch
        });
    } catch (error) {
        console.error('Error requesting recalculation:', error);
        res.status(400).json({
            success: false,
            message: error.message || 'Error requesting recalculation'
        });
    }
};

/**
 * @desc    Grant recalculation permission
 * @route   POST /api/payroll-batch/:id/grant-recalculation
 * @access  Private (SuperAdmin only)
 */
exports.grantRecalculation = async (req, res) => {
    try {
        const { reason, expiryHours = 24 } = req.body;
        const userId = req.user._id || req.user.userId || req.user.id;

        if (!reason) {
            return res.status(400).json({
                success: false,
                message: 'Reason is required'
            });
        }

        const batch = await PayrollBatchService.grantRecalculationPermission(
            req.params.id,
            userId,
            reason,
            expiryHours
        );

        res.status(200).json({
            success: true,
            message: 'Recalculation permission granted',
            data: batch
        });
    } catch (error) {
        console.error('Error granting recalculation:', error);
        res.status(400).json({
            success: false,
            message: error.message || 'Error granting recalculation'
        });
    }
};

/**
 * @desc    Validate payroll batch
 * @route   GET /api/payroll-batch/:id/validation
 * @access  Private
 */
exports.validateBatch = async (req, res) => {
    try {
        const batch = await PayrollBatch.findById(req.params.id);

        if (!batch) {
            return res.status(404).json({
                success: false,
                message: 'Payroll batch not found'
            });
        }

        const validationResult = await batch.validate();
        await batch.save();

        res.status(200).json({
            success: true,
            data: validationResult
        });
    } catch (error) {
        console.error('Error validating batch:', error);
        res.status(500).json({
            success: false,
            message: error.message || 'Error validating batch'
        });
    }
};

/** Loop batch IDs through PayrollBatchService.changeStatus; shared by bulk approve/freeze/complete */
const bulkChangeBatchStatus = async (req, res, targetStatus, verbLabel) => {
    const { batchIds, reason, proceedAnyway } = req.body;
    const userId = req.user._id || req.user.userId || req.user.id;
    const statusOptions = { proceedAnyway: Boolean(proceedAnyway) };

    if (!batchIds || !Array.isArray(batchIds) || batchIds.length === 0) {
        return res.status(400).json({
            success: false,
            message: 'Batch IDs array is required'
        });
    }

    const results = [];
    const errors = [];

    for (const batchId of batchIds) {
        try {
            const batch = await PayrollBatchService.changeStatus(
                batchId,
                targetStatus,
                userId,
                reason,
                statusOptions
            );
            results.push(batch);
        } catch (error) {
            const entry = { batchId, error: error.message };
            if (error.code) entry.code = error.code;
            if (error.salaryPendingEmployees) entry.salaryPendingEmployees = error.salaryPendingEmployees;
            errors.push(entry);
        }
    }

    return res.status(200).json({
        success: true,
        message: `${verbLabel} ${results.length} of ${batchIds.length} batches`,
        data: results,
        errors
    });
};

/**
 * @desc    Bulk approve batches
 * @route   POST /api/payroll-batch/bulk-approve
 * @access  Private (SuperAdmin, HR)
 */
exports.bulkApproveBatches = async (req, res) => {
    try {
        await bulkChangeBatchStatus(req, res, 'approved', 'Approved');
    } catch (error) {
        console.error('Error bulk approving batches:', error);
        res.status(500).json({
            success: false,
            message: error.message || 'Error bulk approving batches'
        });
    }
};

/**
 * @desc    Bulk freeze batches
 * @route   POST /api/payroll-batch/bulk-freeze
 * @access  Private (SuperAdmin, HR)
 */
exports.bulkFreezeBatches = async (req, res) => {
    try {
        await bulkChangeBatchStatus(req, res, 'freeze', 'Frozen');
    } catch (error) {
        console.error('Error bulk freezing batches:', error);
        res.status(500).json({
            success: false,
            message: error.message || 'Error bulk freezing batches'
        });
    }
};

/**
 * @desc    Bulk complete batches
 * @route   POST /api/payroll-batch/bulk-complete
 * @access  Private (SuperAdmin, HR)
 */
exports.bulkCompleteBatches = async (req, res) => {
    try {
        await bulkChangeBatchStatus(req, res, 'complete', 'Completed');
    } catch (error) {
        console.error('Error bulk completing batches:', error);
        res.status(500).json({
            success: false,
            message: error.message || 'Error bulk completing batches'
        });
    }
};

/**
 * @desc    Delete payroll batch (only if pending)
 * @route   DELETE /api/payroll-batch/:id
 * @access  Private (SuperAdmin)
 */
exports.deleteBatch = async (req, res) => {
    try {
        const batch = await PayrollBatch.findById(req.params.id);

        if (!batch) {
            return res.status(404).json({
                success: false,
                message: 'Payroll batch not found'
            });
        }

        if (batch.status !== 'pending') {
            return res.status(400).json({
                success: false,
                message: 'Can only delete batches in pending status'
            });
        }

        await batch.deleteOne();

        res.status(200).json({
            success: true,
            message: 'Payroll batch deleted successfully'
        });
    } catch (error) {
        console.error('Error deleting batch:', error);
        res.status(500).json({
            success: false,
            message: error.message || 'Error deleting batch'
        });
    }
};
/**
 * @desc    Request recalculation permission
 * @route   PUT /api/payroll-batch/:id/request-recalculation
 * @access  Private
 */
exports.requestRecalculation = async (req, res) => {
    try {
        console.log('Requesting recalculation for batch:', req.params.id);
        const { reason } = req.body;
        const userId = req.user._id || req.user.userId || req.user.id;

        const batch = await PayrollBatch.findById(req.params.id);
        if (!batch) {
            return res.status(404).json({
                success: false,
                message: 'Payroll batch not found'
            });
        }

        if (!reason) {
            return res.status(400).json({
                success: false,
                message: 'Reason is required'
            });
        }

        // Ideally this logic should be in the Model or Service, but putting here for now as instance methods seem to exist
        if (typeof batch.requestRecalculationPermission === 'function') {
            await batch.requestRecalculationPermission(userId, reason);
        } else {
            // Fallback if method missing (though it was seen in previous turns)
            batch.recalculationPermission = {
                requestedBy: userId,
                requestedAt: new Date(),
                reason: reason,
                granted: false
            };
            await batch.save();
        }

        res.status(200).json({
            success: true,
            message: 'Permission requested successfully',
            data: batch
        });
    } catch (error) {
        console.error('Error requesting recalculation:', error);
        res.status(500).json({
            success: false,
            message: error.message || 'Error requesting permission'
        });
    }
};

/**
 * @desc    Grant recalculation permission
 * @route   PUT /api/payroll-batch/:id/grant-recalculation
 * @access  Private (SuperAdmin)
 */
exports.grantRecalculation = async (req, res) => {
    try {
        const userId = req.user._id || req.user.userId || req.user.id;
        const { durationHours } = req.body;

        const batch = await PayrollBatch.findById(req.params.id);
        if (!batch) {
            return res.status(404).json({
                success: false,
                message: 'Payroll batch not found'
            });
        }

        if (typeof batch.grantRecalculationPermission === 'function') {
            await batch.grantRecalculationPermission(userId, durationHours || 24);
        } else {
            // Fallback
            const expiresAt = new Date();
            expiresAt.setHours(expiresAt.getHours() + (durationHours || 24));
            batch.recalculationPermission.granted = true;
            batch.recalculationPermission.grantedBy = userId;
            batch.recalculationPermission.grantedAt = new Date();
            batch.recalculationPermission.expiresAt = expiresAt;
            await batch.save();
        }

        res.status(200).json({
            success: true,
            message: 'Permission granted successfully',
            data: batch
        });
    } catch (error) {
        console.error('Error granting permissions:', error);
        res.status(500).json({
            success: false,
            message: error.message || 'Error granting permission'
        });
    }
};
exports.recalculateBatch = async (req, res) => {
    try {
        const { reason } = req.body;
        const userId = req.user._id || req.user.userId || req.user.id;

        if (!reason && ['approved', 'freeze'].includes(req.body.currentStatus)) { // Optional check
            // Reason strictly required for approved batches
        }

        const batch = await PayrollBatchService.recalculateBatch(
            req.params.id,
            userId,
            reason || 'Manual recalculation'
        );

        res.status(200).json({
            success: true,
            message: 'Batch recalculated successfully',
            data: batch
        });
    } catch (error) {
        console.error('Error recalculating batch:', error);
        res.status(400).json({
            success: false,
            message: error.message || 'Error recalculating batch'
        });
    }
};

/**
 * @desc    Rollback batch to previous history state
 * @route   POST /api/payroll-batch/:id/rollback/:historyId
 * @access  Private (SuperAdmin)
 */
exports.rollbackBatch = async (req, res) => {
    try {
        const userId = req.user._id || req.user.userId || req.user.id;
        const { historyId } = req.params;

        const batch = await PayrollBatchService.rollbackBatch(
            req.params.id,
            historyId,
            userId
        );

        res.status(200).json({
            success: true,
            message: 'Batch rolled back successfully',
            data: batch
        });
    } catch (error) {
        console.error('Error rolling back batch:', error);
        res.status(400).json({
            success: false,
            message: error.message || 'Error rolling back batch'
        });
    }
};

/**
 * @desc    Migrate existing batches to include Division ID
 * @route   POST /api/payroll/batches/migrate
 * @access  Private (Super Admin)
 */
exports.migrateBatchDivisions = async (req, res) => {
    try {
        console.log('--- Starting Payroll Batch Division Migration ---');

        // Find batches where division is missing
        const batches = await PayrollBatch.find({
            $or: [
                { division: { $exists: false } },
                { division: null }
            ]
        });

        console.log(`Found ${batches.length} batches to migrate.`);

        let updatedCount = 0;
        let skippedCount = 0;
        let errors = [];
        const Department = require('../../departments/model/Department');
        const PayrollRecord = require('../model/PayrollRecord');
        const Employee = require('../../employees/model/Employee'); // Ensure Employee model is loaded

        for (const batch of batches) {
            try {
                // Strategy 1: Look for any Payroll Record linked to this batch
                // We use payrollBatchId field in PayrollRecord
                let divisionId = null;

                // Attempt to find a record for this batch
                // Since batchId might not be directly stored on all old records if they were legacy, check implementation.
                // Assuming newer records have payrollBatchId. Old records might just match by department/month.

                // Let's rely on finding *any* employee in this batch's department and month that has a calculated record
                const record = await PayrollRecord.findOne({
                    month: batch.month,
                    // We need to resolve employee who is in this batch. 
                    // Batch has department_id. 
                    // Let's find a record for an employee in this department for this month.
                }).populate({
                    path: 'employeeId',
                    match: { department_id: batch.department_id },
                    select: 'division_id'
                });

                // The above query finds a record, but populate match doesn't filter the root finding. 
                // We need to be more specific.

                // Better approach: Find ONE employee record that effectively belongs to this batch
                const linkedRecord = await PayrollRecord.findOne({ payrollBatchId: batch._id }).populate('employeeId');

                if (linkedRecord && linkedRecord.employeeId && linkedRecord.employeeId.division_id) {
                    divisionId = linkedRecord.employeeId.division_id;
                } else {
                    // Fallback: If no direct link (legacy), find any record for this Dept+Month
                    // and check that employee's current division. 
                    // NOTE: Employee might have moved, but this is best effort for legacy.
                    // Actually, if we use the department, we can look up the department's linked divisions.
                    // If department has only 1 division, we use that.
                    const dept = await Department.findById(batch.department_id);
                    if (dept && dept.divisions && dept.divisions.length === 1) {
                        divisionId = dept.divisions[0];
                    } else {
                        // Department has multiple divisions or none.
                        // Try to find ANY record for this month and department
                        // This is expensive but necessary
                        const potentialRecords = await PayrollRecord.find({ month: batch.month }).populate('employeeId');
                        const match = potentialRecords.find(r => r.employeeId && r.employeeId.department_id && r.employeeId.department_id.toString() === batch.department_id.toString());
                        if (match && match.employeeId.division_id) {
                            divisionId = match.employeeId.division_id;
                        }
                    }
                }

                if (divisionId) {
                    batch.division = divisionId;
                    await batch.save();
                    updatedCount++;
                    console.log(`Updated Batch ${batch.batchNumber} (${batch.month}) with Division ${divisionId}`);
                } else {
                    console.warn(`Could not resolve Division for Batch ${batch.batchNumber} (Dept: ${batch.department_id})`);
                    skippedCount++;
                }

            } catch (err) {
                console.error(`Error migrating batch ${batch._id}:`, err);
                errors.push({ batchId: batch._id, error: err.message });
            }
        }

        console.log(`Migration Complete. Updated: ${updatedCount}, Skipped: ${skippedCount}, Errors: ${errors.length}`);

        res.status(200).json({
            success: true,
            message: 'Batch migration completed',
            stats: {
                total: batches.length,
                updated: updatedCount,
                skipped: skippedCount,
                errors: errors.length
            },
            errors
        });

    } catch (error) {
        console.error('Migration Fatal Error:', error);
        res.status(500).json({ success: false, message: error.message });
    }
};
