// @vitest-environment jsdom
import {useState} from 'react';
import {it,expect,afterEach} from 'vitest';
import {render,screen,fireEvent,cleanup,within} from '@testing-library/react';
import {CombinationEditor} from './components/CombinationEditor';
import {ActionPriorityEditor} from './components/ActionPriorityEditor';
import {defaultConfig} from './engine';

function Harness(){const [config,set]=useState(structuredClone(defaultConfig));return <><CombinationEditor config={config} set={patch=>set({...config,...patch})}/><ActionPriorityEditor config={config} set={patch=>set({...config,...patch})}/><output data-testid="config">{JSON.stringify(config)}</output></>;}

afterEach(cleanup);

it('uses native specific-card selects, exposes the OP09-060 shortcut, and excludes Leaders',()=>{
 render(<Harness/>);
 fireEvent.click(screen.getByRole('button',{name:'Emptee Bluffs Island + 1 searcher'}));
 let config=JSON.parse(screen.getByTestId('config').textContent!);
 expect(config.keepGroups).toEqual([[{kind:'card',cardId:'OP09-060',min:1},{kind:'searcher',cardId:'',min:1}]]);
 fireEvent.click(screen.getByRole('button',{name:'Add OR group'}));
 fireEvent.click(screen.getByRole('button',{name:'Add condition to group 2'}));
 fireEvent.change(screen.getByLabelText('Group 2 condition 1'),{target:{value:'card'}});
 fireEvent.change(screen.getByLabelText('Group 2 card 1'),{target:{value:'OP09-048'}});
 fireEvent.change(screen.getByLabelText('Group 2 minimum 1'),{target:{value:'5'}});
 expect(screen.queryByRole('option',{name:/Buggy · OP09-042/i})).toBeNull();
 expect(within(screen.getByLabelText('Group 2 card 1')).getByRole('option',{name:/Dracule Mihawk · OP09-048 · 4 in deck/i})).toBeTruthy();
 config=JSON.parse(screen.getByTestId('config').textContent!);
 expect(config.keepGroups[1][0]).toEqual({kind:'card',cardId:'OP09-048',min:5});
});

it('priority buttons reorder one complete permutation and disable boundary moves',()=>{render(<Harness/>);expect((screen.getByRole('button',{name:'Move OP09-060 up'}) as HTMLButtonElement).disabled).toBe(true);fireEvent.click(screen.getByRole('button',{name:'Move OP09-056 up'}));const order=JSON.parse(screen.getByTestId('config').textContent!).actionPriority;expect(order).toEqual(['OP09-056','OP09-060','OP09-057','EB02-031']);expect((screen.getByRole('button',{name:'Move EB02-031 down'}) as HTMLButtonElement).disabled).toBe(true);});
