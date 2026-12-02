// @vitest-environment jsdom
import {render,screen,fireEvent,cleanup} from '@testing-library/react';
import {it,expect,beforeEach,afterEach,vi} from 'vitest';
import {defaultConfig} from './engine';
import {STORAGE_KEY} from './deck';
const mock=vi.hoisted(()=>({user:null as null|{uid:string},clear:vi.fn()}));
vi.mock('./auth/useGoogleAuth',()=>({useGoogleAuth:()=>({user:mock.user,verifiedGoogle:true})}));
vi.mock('./components/AccountPanel',()=>({AccountPanelView:()=>null}));
vi.mock('./components/CloudSavedDecks',()=>({CloudSavedDecks:({uid}:{uid:string})=><p>Cloud {uid}</p>}));
vi.mock('./components/SavedDecks',()=>({SavedDecks:()=> <p>Guest local</p>}));
vi.mock('./components/CardLibrary',()=>({CardLibrary:({config,setConfig}:any)=><><output>{config.seed}</output><button onClick={()=>setConfig({...config,seed:999})}>Change draft</button></>}));
vi.mock('./useSimulation',()=>({useSimulation:()=>({running:false,result:null,clearError:mock.clear})}));
import App from './App';
beforeEach(()=>{mock.user=null;localStorage.clear();history.replaceState(null,'','#cards');});afterEach(cleanup);
it('guest → A → B → signed out resets account drafts and restores unchanged guest draft',()=>{localStorage.setItem(STORAGE_KEY,JSON.stringify({...defaultConfig,seed:123}));const view=render(<App/>);expect(screen.getByText('123')).toBeTruthy();const original=localStorage.getItem(STORAGE_KEY);mock.user={uid:'alice'};view.rerender(<App/>);expect(screen.getByText(String(defaultConfig.seed))).toBeTruthy();fireEvent.click(screen.getByText('Change draft'));expect(screen.getByText('999')).toBeTruthy();expect(localStorage.getItem(STORAGE_KEY)).toBe(original);mock.user={uid:'bob'};view.rerender(<App/>);expect(screen.queryByText('999')).not.toBeTruthy();expect(screen.getByText('Cloud bob')).toBeTruthy();mock.user=null;view.rerender(<App/>);expect(screen.getByText('123')).toBeTruthy();expect(screen.getByText('Guest local')).toBeTruthy();});

it('returning to the same UID restores only its draft after sign-out',()=>{const view=render(<App/>);mock.user={uid:'alice'};view.rerender(<App/>);fireEvent.click(screen.getByText('Change draft'));mock.user=null;view.rerender(<App/>);expect(screen.queryByText('999')).toBeNull();mock.user={uid:'alice'};view.rerender(<App/>);expect(screen.getByText('999')).toBeTruthy();});
