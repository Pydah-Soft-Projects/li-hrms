import React from 'react';
import { Edit2, Plus, ShieldCheck, ExternalLink, Lock } from 'lucide-react';
import Spinner from '@/components/Spinner';
import { auth } from '@/lib/auth';
import { canApproveProfileField } from '@/lib/permissions';

function getFieldCategory(fieldId: string, formGroups: any): string {
    const fid = (fieldId || '').toLowerCase();
    if (fid === 'profilephoto' || fid === 'profile_photo') return 'Basic Information';
    if (fid.includes('qualification')) return 'Qualifications';
    if (formGroups?.groups && Array.isArray(formGroups.groups)) {
        for (const g of formGroups.groups) {
            if (g.id === fieldId || g.id === fid) return g.label || g.name || 'Custom Section';
            if (Array.isArray(g.fields)) {
                if (g.fields.some((f: any) => f.id === fieldId || (f.id && f.id.toLowerCase() === fid))) {
                    return g.label || g.name || 'General';
                }
            }
        }
    }
    // Standard system field fallbacks
    if (['emp_no', 'employee_name', 'division_id', 'department_id', 'designation_id', 'doj', 'proposedsalary', 'gross_salary', 'second_salary', 'aadhaar_number', 'employee_group_id'].includes(fid)) {
        return 'Basic Information';
    }
    if (['dob', 'gender', 'marital_status', 'blood_group', 'father_name', 'mother_name', 'caste', 'category'].includes(fid)) {
        return 'Personal Information';
    }
    if (['phone', 'phone_number', 'contact_number', 'alternate_phone', 'email', 'personal_email', 'address', 'present_address', 'permanent_address', 'emergency_contact_name', 'emergency_contact_number'].includes(fid)) {
        return 'Contact Information';
    }
    if (['bank_account_no', 'bank_name', 'bank_place', 'ifsc_code', 'salary_mode', 'pf_number', 'esi_number'].includes(fid)) {
        return 'Bank Details';
    }
    if (fid === 'reporting_authority') return 'Reporting Authority';
    return 'Other Information';
}

interface UpdateRequestReviewModalProps {
    request: any;
    rejectComments: string;
    setRejectComments: (comments: string) => void;
    processingUpdateRequest: boolean;
    formGroups: any;
    getFieldLabel: (field: string, settings: any) => string;
    onApprove: (id: string, selectedFields?: string[]) => void;
    onReject: (id: string) => void;
    onClose: () => void;
    divisions?: any[];
    departments?: any[];
    designations?: any[];
    employeeGroups?: any[];
    readOnly?: boolean;
}

export default function UpdateRequestReviewModal({
    request,
    rejectComments,
    setRejectComments,
    processingUpdateRequest,
    formGroups,
    getFieldLabel,
    onApprove,
    onReject,
    onClose,
    divisions = [],
    departments = [],
    designations = [],
    employeeGroups = [],
    readOnly = false,
}: UpdateRequestReviewModalProps) {
    const [selectedFields, setSelectedFields] = React.useState<string[]>([]);

    const currentUser = React.useMemo(() => auth.getUser(), []);
    const isSuperAdmin = currentUser?.role === 'super_admin';
    const profileConfig = (currentUser as any)?.profileApprovalConfig;
    const isRestricted = !isSuperAdmin && profileConfig && profileConfig.allFields === false;
    const allowedFieldsList = isRestricted ? (profileConfig?.allowedFields || []) : null;
    const isFieldAllowed = React.useCallback((field: string) => {
        if (!isRestricted) return true;
        return canApproveProfileField(currentUser as any, field);
    }, [isRestricted, currentUser]);

    const renderTableValue = React.useCallback((data: any[]) => {
        if (!data || data.length === 0) return '—';
        
        // Extract headers from the items (keys of the objects)
        const allKeys = new Set<string>();
        data.forEach(item => {
            if (typeof item === 'object' && item !== null) {
                Object.keys(item).forEach(key => {
                    const lowerKey = key.toLowerCase();
                    if (!['certificateurl', 'certificatefile', '_id', 'id', '__v', 'isprefilled'].includes(lowerKey)) {
                        allKeys.add(key);
                    }
                });
            }
        });
        const headers = Array.from(allKeys);
        
        if (headers.length === 0) return `List (${data.length} items)`;

        return (
            <div className="mt-1 overflow-x-auto rounded-xl border border-slate-100 bg-white dark:border-slate-800 dark:bg-slate-900/40">
                <table className="w-full text-left text-[11px]">
                    <thead className="bg-slate-50/80 dark:bg-slate-900/80 sticky top-0">
                        <tr>
                            {headers.map(header => (
                                <th key={header} className="px-3 py-2 font-black text-slate-500 uppercase tracking-widest whitespace-nowrap border-b border-slate-100 dark:border-slate-800">
                                    {header}
                                </th>
                            ))}
                        </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {data.map((item, idx) => (
                            <tr key={idx} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/30 transition-colors">
                                {headers.map(header => (
                                    <td key={header} className="px-3 py-2 text-slate-700 dark:text-slate-300 whitespace-nowrap font-medium">
                                        {String(item[header] ?? '—')}
                                    </td>
                                ))}
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
        );
    }, []);

    const resolveValue = React.useCallback((val: any, fieldName: string): React.ReactNode => {
        if (val === null || val === undefined || val === '') return '—';

        // Direct Object Check
        if (typeof val === 'object' && val?.name && !Array.isArray(val)) return val.name;
        if (typeof val === 'object' && val?._id && !val.name && !Array.isArray(val)) val = val._id;

        // Handle Stringified JSON (if any, e.g. Qualifications)
        if (typeof val === 'string' && (val.trim().startsWith('[') || val.trim().startsWith('{'))) {
            try {
                const parsed = JSON.parse(val);
                if (Array.isArray(parsed)) {
                    const systemKeys = new Set(['isprefilled', 'status', 'certificateurl', 'certificatefile', '_id', 'id', '__v']);
                    const cleanParsed = parsed.filter((qual: any) => {
                        if (!qual || typeof qual !== 'object') return false;
                        return Object.entries(qual).some(([k, v]) => {
                            return !systemKeys.has(k.toLowerCase()) && v !== null && v !== undefined && String(v).trim() !== '';
                        });
                    });
                    if (cleanParsed.length === 0) return '—';
                    
                    const isTabularGroup = fieldName.toLowerCase().includes('qualification') || 
                                          (Array.isArray(formGroups?.groups) && formGroups.groups.some((g: any) => g.id === fieldName && g.isArray));
                    
                    if (isTabularGroup) {
                        return renderTableValue(cleanParsed);
                    }
                    return `List (${cleanParsed.length} items)`;
                }
                return 'Complex Object';
            } catch (e) {
                // Not valid JSON, continue with normal resolution
            }
        }

        // ID Resolution
        if (fieldName === 'division_id') {
            const found = divisions.find(d => String(d._id) === String(val) || String(d.id) === String(val));
            return found ? found.name : val;
        }
        if (fieldName === 'department_id') {
            const found = departments.find(d => String(d._id) === String(val) || String(d.id) === String(val));
            return found ? found.name : val;
        }
        if (fieldName === 'designation_id' || fieldName === 'designation') {
            const found = designations.find(d => String(d._id) === String(val) || String(d.id) === String(val));
            return found ? found.name : val;
        }
        if (fieldName === 'employee_group_id') {
            const found = employeeGroups.find(g => String(g._id) === String(val) || String(g.id) === String(val));
            return found ? found.name : val;
        }

        if (typeof val === 'object') {
            if (Array.isArray(val)) {
                const isTabularGroup = fieldName.toLowerCase().includes('qualification') || 
                                      (Array.isArray(formGroups?.groups) && formGroups.groups.some((g: any) => g.id === fieldName && g.isArray));
                
                if (isTabularGroup) {
                    return renderTableValue(val);
                }
                return `List (${val.length} items)`;
            }
            return 'Complex Object';
        }

        // Generic Date Check (YYYY-MM-DD or ISO)
        if (typeof val === 'string' && /^\d{4}-\d{2}-\d{2}/.test(val)) {
            try {
                return new Date(val).toLocaleDateString('en-GB');
            } catch (e) {
                return val;
            }
        }

        // Image / Photo Check (URL, data URL, or photo/image field name)
        const isPhotoField = ['profilephoto', 'profile_photo', 'photo', 'avatar', 'image'].includes(fieldName.toLowerCase()) ||
            (typeof val === 'string' && (
                /\.(jpg|jpeg|png|webp|gif|svg)(\?.*)?$/i.test(val) ||
                /^https?:\/\/.*(s3|amazonaws|profiles|photos|images|avatar).*/i.test(val) ||
                val.startsWith('data:image/')
            ));

        if (isPhotoField && typeof val === 'string' && (val.startsWith('http://') || val.startsWith('https://') || val.startsWith('/') || val.startsWith('data:image/'))) {
            return (
                <div className="flex items-center py-1" onClick={(e) => e.stopPropagation()}>
                    <a
                        href={val}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="group/img relative block h-16 w-16 shrink-0 overflow-hidden rounded-2xl border border-slate-200 bg-slate-100 shadow-sm transition hover:scale-105 hover:border-indigo-400 hover:shadow-md dark:border-slate-700 dark:bg-slate-800"
                        title="Click to open image in a new tab"
                    >
                        <img
                            src={val}
                            alt="Profile Photo"
                            className="h-full w-full object-cover"
                            onError={(e) => {
                                (e.target as HTMLElement).style.display = 'none';
                            }}
                        />
                        <div className="absolute inset-0 flex items-center justify-center bg-black/30 opacity-0 transition group-hover/img:opacity-100 text-white">
                            <ExternalLink className="h-5 w-5" />
                        </div>
                    </a>
                </div>
            );
        }

        return String(val);
    }, [divisions, departments, designations, employeeGroups, renderTableValue]);

    React.useEffect(() => {
        if (request?.requestedChanges) {
            const noiseFields = [
                'allData', 'AllData', 'division', 'department', 'designation', 
                'employeeGroup', 'employee_group', 'dynamicFields', 'GenQualifications', 
                'AllAllowanceDeductions', 'leave_stats', 'payroll_stats', 
                'employeeAllowances', 'employeeDeductions', 'isProfileRequest',
                'getQualifications', 'setQualifications', 'updatedAt', 'lastLogin', 
                'createdAt', 'updated_at', 'last_login', 'created_at',
                'v', '_v', '__v'
            ];
            
            const initialFields = Object.entries(request.requestedChanges)
                .filter(([field, newValue]) => {
                    const isNoise = field.startsWith('_') || noiseFields.some(nf => nf.toLowerCase() === field.toLowerCase());
                    if (isNoise) return false;
                    const empData = (request.employeeId || request.employee_id) as Record<string, unknown>;
                    const hasSnapshot = Object.prototype.hasOwnProperty.call(request.previousValues || {}, field);
                    const oldValue = hasSnapshot
                        ? request.previousValues?.[field]
                        : (request.status === 'pending'
                            ? (empData?.[field] ?? (empData?.dynamicFields as any)?.[field])
                            : undefined);

                    const normalize = (v: any) => {
                        if (v === null || v === undefined || v === '' || v === 0 || v === '0' || v === false || v === 'false') return null;
                        if (v === true || v === 'true') return true;
                        if (typeof v === 'string' && !isNaN(Number(v)) && v.trim() !== '') return Number(v);
                        if (Array.isArray(v) && v.length === 0) return null;
                        if (typeof v === 'object' && Object.keys(v).length === 0 && !(v instanceof Date)) return null;
                        if (typeof v === 'string') return v.trim();
                        return v;
                    };

                    const nOld = normalize(oldValue);
                    const nNew = normalize(newValue);
                    if (JSON.stringify(nOld) === JSON.stringify(nNew)) return false;

                    // For processed requests, if no old snapshot exists, keep the field visible.
                    if (request.status !== 'pending' && !hasSnapshot) return true;

                    const formattedOld = resolveValue(oldValue, field);
                    const formattedNew = resolveValue(newValue, field);
                    if (formattedOld === formattedNew) return false;

                    // If user is restricted, only auto-select fields within approval scope
                    if (isRestricted && !isFieldAllowed(field)) return false;

                    return true;
                })
                .map(([field]) => field);
            setSelectedFields(initialFields);
        }
    }, [request, isRestricted, isFieldAllowed]);

    const toggleField = (field: string) => {
        if (!isFieldAllowed(field)) return;
        setSelectedFields(prev => 
            prev.includes(field) ? prev.filter(f => f !== field) : [...prev, field]
        );
    };


    return (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4">
            <div className="absolute inset-0 bg-slate-900/60 backdrop-blur-sm" onClick={onClose} />
            <div className="relative w-full max-w-2xl overflow-hidden rounded-3xl bg-white shadow-2xl dark:bg-slate-950">
                {/* Modal Header */}
                <div className="flex items-center justify-between border-b border-slate-100 p-6 dark:border-slate-800">
                    <div className="flex items-center gap-4">
                        <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600 dark:bg-indigo-900/30">
                            <ShieldCheck className="h-6 w-6" />
                        </div>
                        <div>
                            <h3 className="text-xl font-bold text-slate-900 dark:text-slate-100">Review Update Request</h3>
                            <p className="text-sm text-slate-500">From {(request.employeeId || request.employee_id)?.employee_name} ({request.emp_no})</p>
                            <p className="text-xs text-slate-400 mt-1">Applied by: {request.createdBy?.name || 'Unknown User'}</p>
                        </div>
                    </div>
                    <button
                        onClick={onClose}
                        className="rounded-xl p-2 text-slate-400 transition-colors hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                        <Plus className="h-6 w-6 rotate-45" />
                    </button>
                </div>

                {/* Modal Body */}
                <div className="max-h-[60vh] overflow-y-auto p-6 space-y-4">
                    {isRestricted && (
                        <div className="flex items-center gap-2.5 rounded-xl border border-purple-200 bg-purple-50/70 p-3 text-xs text-purple-800 dark:border-purple-800/60 dark:bg-purple-950/40 dark:text-purple-300">
                            <ShieldCheck className="h-4 w-4 shrink-0 text-purple-600 dark:text-purple-400" />
                            <span>
                                Your profile approval permission is restricted to specific fields ({allowedFieldsList?.length || 0} allowed). Fields outside your scope are locked and cannot be approved by your account.
                            </span>
                        </div>
                    )}
                    <div className="space-y-4">
                        <div className="grid grid-cols-2 gap-4 rounded-xl bg-slate-50 p-3 text-xs font-bold uppercase tracking-wider text-slate-500 dark:bg-slate-900">
                            <span>Current Value</span>
                            <span>Requested Change</span>
                        </div>
                        {Object.entries(request.requestedChanges)
                            .filter(([field, newValue]) => {
                                const noiseFields = [
                                    'allData', 'AllData', 'division', 'department', 'designation', 
                                    'employeeGroup', 'employee_group', 'dynamicFields', 'GenQualifications', 
                                    'AllAllowanceDeductions', 'leave_stats', 'payroll_stats', 
                                    'employeeAllowances', 'employeeDeductions', 'isProfileRequest',
                                    'getQualifications', 'setQualifications', 'updatedAt', 'lastLogin', 
                                    'createdAt', 'updated_at', 'last_login', 'created_at',
                                    'v', '_v', '__v'
                                ];
                                
                                const isNoise = field.startsWith('_') || noiseFields.some(nf => nf.toLowerCase() === field.toLowerCase());
                                if (isNoise) return false;
                                const empData = (request.employeeId || request.employee_id) as Record<string, unknown>;
                                const hasSnapshot = Object.prototype.hasOwnProperty.call(request.previousValues || {}, field);
                                const oldValue = hasSnapshot
                                    ? request.previousValues?.[field]
                                    : (request.status === 'pending'
                                        ? (empData?.[field] ?? (empData?.dynamicFields as any)?.[field])
                                        : undefined);

                                const normalize = (v: any) => {
                                    if (v === null || v === undefined || v === '' || v === 0 || v === '0' || v === false || v === 'false') return null;
                                    if (v === true || v === 'true') return true;
                                    if (typeof v === 'string' && !isNaN(Number(v)) && v.trim() !== '') return Number(v);
                                    if (Array.isArray(v) && v.length === 0) return null;
                                    if (typeof v === 'object' && Object.keys(v).length === 0 && !(v instanceof Date)) return null;
                                    if (typeof v === 'string') return v.trim();
                                    return v;
                                };

                                const nOld = normalize(oldValue);
                                const nNew = normalize(newValue);
                                if (JSON.stringify(nOld) === JSON.stringify(nNew)) return false;

                                if (request.status !== 'pending' && !hasSnapshot) return true;

                                const formattedOld = resolveValue(oldValue, field);
                                const formattedNew = resolveValue(newValue, field);
                                if (formattedOld === formattedNew) return false;

                                if (isRestricted && !isFieldAllowed(field)) return false;

                                return true;
                            })
                            .map(([field, newValue]) => {
                                const isSelected = selectedFields.includes(field);
                                const empData = (request.employeeId || request.employee_id) as Record<string, unknown>;
                                const oldValue = request.previousValues?.[field] ??
                                    empData?.[field] ??
                                    (empData?.dynamicFields as any)?.[field];

                                const formattedOld = resolveValue(oldValue, field);
                                const formattedNew = resolveValue(newValue, field);

                                if (request.status === 'pending' && formattedOld === formattedNew) return null;

                                const fieldAllowed = isFieldAllowed(field);

                                 return (
                                    <div 
                                        key={field} 
                                        onClick={() => !readOnly && fieldAllowed && request.status === 'pending' && toggleField(field)}
                                        className={`group relative space-y-2 rounded-2xl border p-4 transition-all ${
                                            !readOnly && request.status === 'pending' && fieldAllowed ? 'cursor-pointer' : 'cursor-not-allowed'
                                        } ${
                                            !fieldAllowed
                                                ? 'border-amber-200/60 bg-amber-50/20 dark:border-amber-900/30 dark:bg-amber-950/10 opacity-70'
                                                : isSelected 
                                                ? 'border-indigo-100 bg-indigo-50/30 dark:border-indigo-900/40 dark:bg-indigo-900/10 shadow-sm' 
                                                : 'border-slate-100 bg-white dark:border-slate-800 dark:bg-transparent opacity-60 grayscale-[0.5]'
                                        }`}
                                    >
                                        <div className="flex items-center justify-between gap-2">
                                            <div className="flex items-center gap-2">
                                                {!readOnly && request.status === 'pending' && (
                                                    <div className={`flex h-5 w-5 items-center justify-center rounded-md border transition-all ${
                                                        !fieldAllowed
                                                            ? 'border-amber-300 bg-amber-100 text-amber-700 dark:border-amber-800 dark:bg-amber-900/50 dark:text-amber-300'
                                                            : isSelected 
                                                            ? 'border-indigo-500 bg-indigo-500 text-white' 
                                                            : 'border-slate-300 bg-white dark:border-slate-700 dark:bg-slate-900'
                                                    }`}>
                                                        {!fieldAllowed ? <Lock className="h-3 w-3" /> : isSelected && <Plus className="h-3.5 w-3.5" />}
                                                    </div>
                                                )}
                                                <span className={`text-[10px] font-black uppercase tracking-widest ${
                                                    !fieldAllowed ? 'text-amber-700 dark:text-amber-400' : isSelected ? 'text-indigo-600 dark:text-indigo-400' : 'text-slate-400'
                                                }`}>
                                                    {field.toLowerCase() === 'profilephoto' || field.toLowerCase() === 'profile_photo' ? 'Profile Photo' : getFieldLabel(field, formGroups)}
                                                </span>
                                                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[9px] font-medium text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                                                    {getFieldCategory(field, formGroups)}
                                                </span>
                                            </div>
                                            {!fieldAllowed ? (
                                                <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800 dark:bg-amber-950/50 dark:text-amber-300 flex items-center gap-1">
                                                    <Lock className="h-2.5 w-2.5" />
                                                    Outside scope
                                                </span>
                                            ) : !readOnly && request.status === 'pending' && isSelected ? (
                                                <span className="text-[10px] font-bold text-indigo-400 opacity-0 group-hover:opacity-100 transition-opacity">Selected for update</span>
                                            ) : null}
                                        </div>
                                        <div className="grid grid-cols-2 gap-8">
                                            <div className={`text-sm ${typeof formattedOld === 'string' ? 'text-slate-500 line-through decoration-red-300/50' : ''}`}>
                                                {formattedOld}
                                            </div>
                                            <div className={`text-sm ${typeof formattedNew === 'string' ? 'font-semibold text-slate-900 dark:text-slate-100' : ''}`}>
                                                {formattedNew}
                                            </div>
                                        </div>
                                    </div>
                                );
                            })}
                    </div>

                    {!readOnly && request.status === 'pending' && (
                        <div className="mt-8 border-t border-slate-100 pt-6 dark:border-slate-800">
                            <label className="mb-2 block text-sm font-semibold text-slate-700 dark:text-slate-300">
                                Rejection Comments (Optional)
                            </label>
                            <textarea
                                value={rejectComments}
                                onChange={(e) => setRejectComments(e.target.value)}
                                placeholder="Enter reason if rejecting..."
                                className="w-full rounded-2xl border border-slate-200 bg-white p-4 text-sm transition-all focus:border-indigo-400 focus:outline-none focus:ring-4 focus:ring-indigo-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:focus:ring-indigo-900/20"
                                rows={3}
                            />
                        </div>
                    )}
                </div>

                {/* Modal Footer */}
                <div className="flex items-center justify-end gap-3 bg-slate-50/50 p-6 dark:bg-slate-900/50">
                    <button
                        onClick={onClose}
                        className="rounded-xl px-6 py-2.5 text-sm font-semibold text-slate-600 transition-all hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
                    >
                        Close
                    </button>
                    {!readOnly && request.status === 'pending' && (
                        <>
                            <button
                                onClick={() => onReject(request._id)}
                                disabled={processingUpdateRequest}
                                className="rounded-xl bg-red-50 px-6 py-2.5 text-sm font-bold text-red-600 transition-all hover:bg-red-100 disabled:opacity-50 dark:bg-red-900/20"
                            >
                                Reject
                            </button>
                            <button
                                onClick={() => onApprove(request._id, selectedFields)}
                                disabled={processingUpdateRequest || selectedFields.length === 0}
                                className="group relative flex items-center gap-2 rounded-xl bg-indigo-600 px-8 py-2.5 text-sm font-bold text-white shadow-lg shadow-indigo-600/20 transition-all hover:bg-indigo-700 hover:shadow-indigo-600/40 disabled:opacity-50"
                            >
                                {processingUpdateRequest ? (
                                    <Spinner className="h-4 w-4 border-white" />
                                ) : (
                                    <ShieldCheck className="h-4 w-4" />
                                )}
                                Approve {selectedFields.length > 0 ? (selectedFields.length === Object.keys(request.requestedChanges).length ? 'All Changes' : `${selectedFields.length} Selected`) : 'Changes'}
                            </button>
                        </>
                    )}
                </div>
            </div>
        </div>
    );
}
