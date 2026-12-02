// @vitest-environment jsdom
import {act,renderHook,cleanup} from '@testing-library/react';
import {it,expect,afterEach,vi} from 'vitest';
import {useWorkingDraft,accountDraftKey} from './useWorkingDraft';
import {defaultConfig} from './engine';
import {STORAGE_KEY} from './deck';
afterEach(()=>{cleanup();localStorage.clear();vi.restoreAllMocks();});
it('account draft survives unmount/reload without touching guest or another UID',()=>{localStorage.setItem(STORAGE_KEY,JSON.stringify({...defaultConfig,seed:123}));const a=renderHook(()=>useWorkingDraft('alice'));act(()=>a.result.current.setConfig({...defaultConfig,seed:987}));expect(JSON.parse(localStorage.getItem(accountDraftKey('alice'))!).seed).toBe(987);a.unmount();const b=renderHook(()=>useWorkingDraft('bob'));expect(b.result.current.config.seed).toBe(defaultConfig.seed);b.unmount();const again=renderHook(()=>useWorkingDraft('alice'));expect(again.result.current.config.seed).toBe(987);expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!).seed).toBe(123);});
it('unreadable UID draft is warned about and not silently overwritten',()=>{const key=accountDraftKey('alice');localStorage.setItem(key,'not-json');const {result}=renderHook(()=>useWorkingDraft('alice'));expect(result.current.saveWarning).toContain('not been overwritten');expect(localStorage.getItem(key)).toBe('not-json');act(()=>result.current.setConfig({...defaultConfig,seed:987}));expect(result.current.saveWarning).toBe('');expect(JSON.parse(localStorage.getItem(key)!).seed).toBe(987);});
it('storage failure is explicitly not-saved, including account drafts',()=>{vi.spyOn(Storage.prototype,'setItem').mockImplementation(()=>{throw new Error('quota');});const {result}=renderHook(()=>useWorkingDraft('alice'));expect(result.current.saveWarning).toContain('NOT saved locally');expect(result.current.config).toEqual(defaultConfig);});
