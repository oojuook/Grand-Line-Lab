// @vitest-environment jsdom
import {render,screen,fireEvent,cleanup} from '@testing-library/react';
import {it,expect,beforeEach,afterEach,vi} from 'vitest';
import {defaultConfig} from './engine';
import {accountDraftKey} from './useWorkingDraft';
const mock=vi.hoisted(()=>({user:null as null|{uid:string;displayName:string},clear:vi.fn()}));
vi.mock('./auth/useGoogleAuth',()=>({useGoogleAuth:()=>({user:mock.user,verifiedGoogle:true,loading:false,busy:false,master:false,error:'',setupError:'',signIn:vi.fn(),signOut:vi.fn(),refreshRole:vi.fn()})}));
vi.mock('./components/AccountPanel',()=>({AccountPanelView:()=>null}));
vi.mock('./components/CloudSavedDecks',()=>({CloudSavedDecks:({uid}:{uid:string})=><p>Cloud {uid}</p>}));
vi.mock('./components/CardLibrary',()=>({CardLibrary:({config,setConfig}:any)=><><output>{config.seed}</output><button onClick={()=>setConfig({...config,seed:999})}>Change draft</button></>}));
vi.mock('./useSimulation',()=>({useSimulation:()=>({running:false,result:null,clearError:mock.clear})}));
vi.mock('./useEntitlement',()=>({useEntitlement:()=>({entitlement:{active:true,plan:'monthly',source:'stripe',expiresAt:null,owner:false,quarantined:false},loading:false,error:'',refresh:vi.fn()})}));
vi.mock('./components/OwnerAccess',()=>({OwnerAccess:()=>null}));
import App from './App';
beforeEach(()=>{mock.user={uid:'alice',displayName:'Alice'};localStorage.clear();history.replaceState(null,'','#cards');});afterEach(cleanup);

it('per-UID drafts never leak between accounts and are restored on return',()=>{
 const view=render(<App/>);
 expect(screen.getByText(String(defaultConfig.seed))).toBeTruthy();
 fireEvent.click(screen.getByText('Change draft'));
 expect(screen.getByText('999')).toBeTruthy();
 expect(JSON.parse(localStorage.getItem(accountDraftKey('alice'))!).seed).toBe(999);
 mock.user={uid:'bob',displayName:'Bob'};
 view.rerender(<App/>);
 expect(screen.getByText(String(defaultConfig.seed))).toBeTruthy();
 expect(screen.getByText('Cloud bob')).toBeTruthy();
 expect(localStorage.getItem(accountDraftKey('alice'))).toContain('999');
 mock.user={uid:'alice',displayName:'Alice'};
 view.rerender(<App/>);
 expect(screen.getByText('999')).toBeTruthy();
});

it('an unauthenticated visitor only sees the public landing page, never the lab',()=>{
 mock.user=null;
 render(<App/>);
 expect(screen.getByRole('heading',{name:/Will your card show up/})).toBeTruthy();
 expect(screen.queryByText('Cloud alice')).toBeNull();
 expect(screen.queryByRole('button',{name:'Simulator'})).toBeNull();
});
