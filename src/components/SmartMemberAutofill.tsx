import React, { useState, useRef, useEffect, useMemo } from 'react';
import { Member } from '../types';
import { useApp } from '../context/AppContext';
import { Phone, Mail } from 'lucide-react';

interface SmartMemberAutofillProps {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  onSelectMember: (payer: Member) => void;
  placeholder?: string;
  required?: boolean;
  disabled?: boolean;
  label?: string;
  autoFocus?: boolean;
}

/**
 * Smart Payer Autofill Component
 * Searches strictly through the database for previous payers who have paid before.
 * Auto-populates telephone and email into the receipt form.
 * Does not include non-paying system users, and Member ID has been removed.
 */
export const SmartMemberAutofill: React.FC<SmartMemberAutofillProps> = ({
  id = 'smart-payer-name',
  value,
  onChange,
  onSelectMember,
  required = false,
  disabled = false,
  label = 'Payer Full Name',
  autoFocus = false
}) => {
  const { payers } = useApp();

  // Strict list of actual past payers who have paid in the database
  const payerList = useMemo(() => {
    return payers || [];
  }, [payers]);

  const [isOpen, setIsOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState<number>(-1);
  const containerRef = useRef<HTMLDivElement>(null);

  // Only suggest previous payers after the user starts typing a name.
  const filteredPayers = useMemo(() => {
    const q = (value || '').trim().toLowerCase();
    if (!q) return [];
    return payerList
      .filter(p => (p.name || '').toLowerCase().includes(q))
      .slice(0, 8);
  }, [payerList, value]);

  // Handle clicking outside to dismiss the suggestions dropdown
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleSelect = (payer: Member) => {
    onChange(payer.name);
    onSelectMember(payer);
    setIsOpen(false);
    setHighlightedIndex(-1);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!isOpen) {
      if (value.trim() && (e.key === 'ArrowDown' || e.key === 'Enter')) {
        setIsOpen(true);
      }
      return;
    }

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlightedIndex(prev => (prev < filteredPayers.length - 1 ? prev + 1 : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightedIndex(prev => (prev > 0 ? prev - 1 : filteredPayers.length - 1));
    } else if (e.key === 'Enter') {
      if (highlightedIndex >= 0 && highlightedIndex < filteredPayers.length) {
        e.preventDefault();
        handleSelect(filteredPayers[highlightedIndex]);
      }
    } else if (e.key === 'Escape') {
      setIsOpen(false);
      setHighlightedIndex(-1);
    }
  };

  return (
    <div ref={containerRef} className="relative group w-full">
      {/* Input Field with Floating Label */}
      <div className="relative">
        <input
          id={id}
          type="text"
          value={value}
          disabled={disabled}
          autoFocus={autoFocus}
          required={required}
          onChange={(e) => {
            const nextValue = e.target.value;
            onChange(nextValue);
            setIsOpen(nextValue.trim().length > 0);
            setHighlightedIndex(-1);
          }}
          onFocus={() => {
            setIsOpen(value.trim().length > 0 && payerList.length > 0);
          }}
          onKeyDown={handleKeyDown}
          placeholder=" "
          autoComplete="off"
          className="peer w-full px-4 pt-5 pb-2.5 rounded-2xl bg-slate-50/80 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700/80 text-slate-900 dark:text-white placeholder-transparent text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500 transition-all duration-200 shadow-inner pr-4"
        />
        <label
          htmlFor={id}
          className="absolute left-4 top-2 text-[10px] font-bold text-slate-400 uppercase tracking-wider transition-all duration-200 pointer-events-none peer-placeholder-shown:top-3.5 peer-placeholder-shown:text-xs peer-placeholder-shown:font-medium peer-placeholder-shown:normal-case peer-placeholder-shown:tracking-normal peer-focus:top-1.5 peer-focus:text-[10px] peer-focus:font-bold peer-focus:text-blue-600 dark:peer-focus:text-blue-400 peer-focus:uppercase peer-focus:tracking-wider"
        >
          {label} {required && <span className="text-red-500">*</span>}
        </label>
      </div>

      {/* Floating Suggestions Dropdown */}
      {isOpen && (
        <div className="absolute left-0 right-0 top-full mt-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl z-50 overflow-hidden divide-y divide-slate-100 dark:divide-slate-800/80 animate-in fade-in slide-in-from-top-1 duration-150">
          {filteredPayers.length > 0 ? (
            <ul className="max-h-72 overflow-y-auto overscroll-contain py-1">
              {filteredPayers.map((payer, idx) => {
                const isHighlighted = idx === highlightedIndex;
                return (
                  <li
                    key={payer.id || `${payer.name}-${payer.phone}-${idx}`}
                    onMouseEnter={() => setHighlightedIndex(idx)}
                    onClick={() => handleSelect(payer)}
                    className={`px-4 py-3 cursor-pointer transition-colors ${
                      isHighlighted
                        ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-900 dark:text-blue-100'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/60 text-slate-800 dark:text-slate-200'
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-bold truncate">{payer.name}</p>
                      <div className="flex flex-wrap gap-x-4 gap-y-1 mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                        {payer.phone && (
                          <span className="flex items-center gap-1 font-mono text-slate-700 dark:text-slate-300 font-semibold">
                            <Phone className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                            {payer.phone}
                          </span>
                        )}
                        {payer.email && (
                          <span className="flex items-center gap-1 min-w-0 truncate text-slate-600 dark:text-slate-400">
                            <Mail className="w-3 h-3 text-blue-500 shrink-0" />
                            <span className="truncate">{payer.email}</span>
                          </span>
                        )}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          ) : (
            <div className="p-4 text-center text-xs text-slate-500 dark:text-slate-400 space-y-1">
              <p className="font-semibold text-slate-700 dark:text-slate-300">
                No previous payment found for &ldquo;{value}&rdquo;
              </p>
              <p className="text-[11px] text-slate-400">
                You can enter their telephone and email below. Once issued, their details will be saved to the database for future autofill.
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
