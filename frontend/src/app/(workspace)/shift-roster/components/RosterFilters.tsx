import React, { memo } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { navigateMonth } from '@/lib/shiftRoster/utils';
import { RosterFiltersProps } from '@/lib/shiftRoster/types';
import { MultiSelect } from '@/components/MultiSelect';

const RosterFilters = memo(({
    selectedDivision,
    setSelectedDivision,
    divisions,
    selectedDept,
    setSelectedDept,
    departments,
    selectedDesignation,
    setSelectedDesignation,
    designations,
    selectedGroup,
    setSelectedGroup,
    groups,
    month,
    setMonth,
    setPage,
    cycleDates
}: RosterFiltersProps) => {
    return (
        <div className="w-full flex flex-wrap items-center gap-2.5">
            {/* Division Filter */}
            <MultiSelect
                options={divisions.map((d) => ({ id: d._id, name: d.name }))}
                selectedIds={selectedDivision}
                onChange={(vals) => {
                    setSelectedDivision(vals);
                    setSelectedDesignation([]);
                    setSelectedGroup([]);
                    setPage(1);
                }}
                placeholder="All Divisions"
                className="flex-1 min-w-[150px] sm:flex-none sm:w-[170px]"
            />

            {/* Department Filter */}
            <MultiSelect
                options={departments.map((d) => ({ id: d._id, name: d.name }))}
                selectedIds={selectedDept}
                onChange={(vals) => {
                    setSelectedDept(vals);
                    setSelectedDesignation([]);
                    setSelectedGroup([]);
                    setPage(1);
                }}
                placeholder="All Depts"
                className="flex-1 min-w-[150px] sm:flex-none sm:w-[175px]"
            />

            {/* Designation Filter */}
            <MultiSelect
                options={designations.map((d) => ({ id: d._id, name: d.name }))}
                selectedIds={selectedDesignation}
                onChange={(vals) => {
                    setSelectedDesignation(vals);
                    setSelectedGroup([]);
                    setPage(1);
                }}
                placeholder="All Designations"
                className="flex-1 min-w-[150px] sm:flex-none sm:w-[175px]"
            />

            {/* Group Filter */}
            <MultiSelect
                options={groups.map((g) => ({ id: g._id, name: g.name }))}
                selectedIds={selectedGroup}
                onChange={(vals) => {
                    setSelectedGroup(vals);
                    setPage(1);
                }}
                placeholder="All Groups"
                className="flex-1 min-w-[140px] sm:flex-none sm:w-[165px]"
            />

            {/* Month Navigator: Prev / Cycle Label / Next */}
            <div className="w-full sm:w-auto flex items-center gap-0 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden shadow-sm bg-white dark:bg-slate-900">
                <button
                    onClick={() => { setMonth(navigateMonth(month, 'prev')); setPage(1); }}
                    className="flex items-center justify-center w-8 h-9 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 dark:text-slate-400 transition-colors border-r border-slate-200 dark:border-slate-800"
                    title="Previous month"
                >
                    <ChevronLeft size={14} />
                </button>
                <div className="px-4 py-2 text-[10px] font-black uppercase tracking-widest text-slate-700 dark:text-slate-200 whitespace-nowrap min-w-[150px] text-center">
                    {cycleDates ? cycleDates.label : month}
                </div>
                <button
                    onClick={() => { setMonth(navigateMonth(month, 'next')); setPage(1); }}
                    className="flex items-center justify-center w-8 h-9 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 dark:text-slate-400 transition-colors border-l border-slate-200 dark:border-slate-800"
                    title="Next month"
                >
                    <ChevronRight size={14} />
                </button>
            </div>
        </div>
    );
});

RosterFilters.displayName = 'RosterFilters';

export default RosterFilters;
