/**
 * Attendance Settings Controller
 * Handles attendance settings (processing mode, feature flags, summary columns)
 */

const AttendanceSettings = require('../model/AttendanceSettings');
const { normalizeCompleteSummaryColumns } = require('../constants/completeSummaryColumns');
const { recordSettingAudit } = require('../../settings/services/settingsAuditService');
const { invalidatePresenceThresholdsCache } = require('../services/shiftPresenceResolutionService');

/**
 * @desc    Get attendance settings
 * @route   GET /api/attendance/settings
 * @access  Private (Super Admin, Sub Admin)
 */
exports.getSettings = async (req, res) => {
  try {
    const settings = await AttendanceSettings.getSettings();
    let rawCompleteCols = settings.completeSummaryColumns;
    if (rawCompleteCols && typeof rawCompleteCols.toObject === 'function') {
      rawCompleteCols = rawCompleteCols.toObject();
    }
    const completeSummaryColumns = normalizeCompleteSummaryColumns(rawCompleteCols);

    const dataObj = settings.toObject();
    dataObj.completeSummaryColumns = completeSummaryColumns;

    try {
      const AttendanceDeductionSettings = require('../model/AttendanceDeductionSettings');
      const attDed = await AttendanceDeductionSettings.getActiveSettings();
      dataObj.evaluationMode = attDed?.deductionRules?.evaluationMode || 'combined';
    } catch {
      dataObj.evaluationMode = 'combined';
    }

    res.status(200).json({
      success: true,
      data: dataObj,
    });

  } catch (error) {
    console.error('Error fetching attendance settings:', error);
    res.status(500).json({
      success: false,
      message: error.message || 'Failed to fetch attendance settings',
    });
  }
};

/**
 * @desc    Update attendance settings
 * @route   PUT /api/attendance/settings
 * @access  Private (Super Admin, Sub Admin)
 */
exports.updateSettings = async (req, res) => {
  try {
    // Only Super Admin and Sub Admin can update
    if (!['super_admin', 'sub_admin'].includes(req.user.role)) {
      return res.status(403).json({
        success: false,
        message: 'Not authorized to update attendance settings',
      });
    }

    const {
      dataSource,
      previousDayLinking,
      processingMode,
      presenceThresholds,
      featureFlags,
      completeSummaryColumns: bodyCompleteSummaryColumns,
    } = req.body;

    const settings = await AttendanceSettings.getSettings();
    const previousSnapshot = settings ? (settings.toObject ? settings.toObject() : JSON.parse(JSON.stringify(settings))) : null;

    if (dataSource !== undefined) {
      settings.dataSource = dataSource;
    }

    if (previousDayLinking) {
      if (previousDayLinking.enabled !== undefined) {
        settings.previousDayLinking.enabled = previousDayLinking.enabled;
      }
      if (previousDayLinking.requireConfirmation !== undefined) {
        settings.previousDayLinking.requireConfirmation = previousDayLinking.requireConfirmation;
      }
    }

    if (processingMode) {
      if (processingMode.mode !== undefined) {
        settings.processingMode.mode = processingMode.mode;
      }
      if (processingMode.strictCheckInOutOnly !== undefined) {
        settings.processingMode.strictCheckInOutOnly = processingMode.strictCheckInOutOnly;
      }
      if (settings.processingMode.mode === 'multi_shift') {
        settings.processingMode.strictCheckInOutOnly = true;
      }
      if (processingMode.continuousSplitThresholdHours !== undefined) {
        settings.processingMode.continuousSplitThresholdHours = processingMode.continuousSplitThresholdHours;
      }
      if (processingMode.splitMinGapHours !== undefined) {
        settings.processingMode.splitMinGapHours = processingMode.splitMinGapHours;
      }
      if (processingMode.maxShiftsPerDay !== undefined) {
        settings.processingMode.maxShiftsPerDay = processingMode.maxShiftsPerDay;
      }
      if (processingMode.rosterStrictWhenPresent !== undefined) {
        settings.processingMode.rosterStrictWhenPresent = processingMode.rosterStrictWhenPresent;
      }
      if (processingMode.postShiftOutMarginHours !== undefined) {
        settings.processingMode.postShiftOutMarginHours = processingMode.postShiftOutMarginHours;
      }
    }

    if (presenceThresholds && typeof presenceThresholds === 'object') {
      if (!settings.presenceThresholds) settings.presenceThresholds = {};
      if (presenceThresholds.enabled !== undefined) {
        settings.presenceThresholds.enabled = Boolean(presenceThresholds.enabled);
      }
      if (presenceThresholds.presentMinPercentage !== undefined) {
        const pVal = Number(presenceThresholds.presentMinPercentage);
        if (!Number.isFinite(pVal) || pVal < 1 || pVal > 100) {
          return res.status(400).json({
            success: false,
            message: 'Present minimum percentage must be between 1 and 100',
          });
        }
        settings.presenceThresholds.presentMinPercentage = pVal;
      }
      if (presenceThresholds.halfDayMinPercentage !== undefined) {
        const hVal = Number(presenceThresholds.halfDayMinPercentage);
        if (!Number.isFinite(hVal) || hVal < 1 || hVal > 99) {
          return res.status(400).json({
            success: false,
            message: 'Half-day minimum percentage must be between 1 and 99',
          });
        }
        settings.presenceThresholds.halfDayMinPercentage = hVal;
      }
      const effectivePresent = Number(settings.presenceThresholds.presentMinPercentage ?? 90);
      const effectiveHalf = Number(settings.presenceThresholds.halfDayMinPercentage ?? 50);
      if (effectiveHalf >= effectivePresent) {
        return res.status(400).json({
          success: false,
          message: 'Half-day minimum percentage must be less than Present minimum percentage',
        });
      }
    }

    if (featureFlags) {
      if (featureFlags.allowInTimeEditing !== undefined) {
        if (!settings.featureFlags) settings.featureFlags = {};
        settings.featureFlags.allowInTimeEditing = featureFlags.allowInTimeEditing;
      }
      if (featureFlags.allowOutTimeEditing !== undefined) {
        if (!settings.featureFlags) settings.featureFlags = {};
        settings.featureFlags.allowOutTimeEditing = featureFlags.allowOutTimeEditing;
      }
      if (featureFlags.allowAttendanceUpload !== undefined) {
        if (!settings.featureFlags) settings.featureFlags = {};
        settings.featureFlags.allowAttendanceUpload = featureFlags.allowAttendanceUpload;
      }
      if (featureFlags.allowShiftChange !== undefined) {
        if (!settings.featureFlags) settings.featureFlags = {};
        settings.featureFlags.allowShiftChange = featureFlags.allowShiftChange;
      }
      if (featureFlags.partialDaysContributeToPayableShifts !== undefined) {
        if (!settings.featureFlags) settings.featureFlags = {};
        settings.featureFlags.partialDaysContributeToPayableShifts =
          Boolean(featureFlags.partialDaysContributeToPayableShifts);
      }
    }

    if (bodyCompleteSummaryColumns !== undefined && bodyCompleteSummaryColumns !== null) {
      const normalized = normalizeCompleteSummaryColumns(bodyCompleteSummaryColumns);
      if (!settings.completeSummaryColumns) {
        settings.completeSummaryColumns = {};
      }
      Object.assign(settings.completeSummaryColumns, normalized);
    }

    // Partial→payable only applies in single-shift (1/day) processing; never in multi-shift.
    if (settings.processingMode?.mode !== 'single_shift') {
      if (!settings.featureFlags) settings.featureFlags = {};
      settings.featureFlags.partialDaysContributeToPayableShifts = false;
    }

    await settings.save();
    invalidatePresenceThresholdsCache();

    await recordSettingAudit({
      settingKey: 'attendance_settings',
      category: 'attendance',
      action: 'update',
      previousValue: previousSnapshot,
      newValue: settings.toObject ? settings.toObject() : settings,
      req,
      description: 'Updated attendance general settings',
    });

    res.status(200).json({
      success: true,
      message: 'Attendance settings updated successfully',
      data: settings,
    });

  } catch (error) {
    console.error('Error updating attendance settings:', error);
    res.status(500).json({
      success: false,
      message: error.message || 'Failed to update attendance settings',
    });
  }
};
