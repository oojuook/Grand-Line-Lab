import * as React from 'react';
import {Slot} from '@radix-ui/react-slot';
import {cva,type VariantProps} from 'class-variance-authority';
import {clsx,type ClassValue} from 'clsx';
import {twMerge} from 'tailwind-merge';
export const cn=(...input:ClassValue[])=>twMerge(clsx(input));
const styles=cva('inline-flex items-center justify-center gap-2 rounded-xl text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50',{variants:{variant:{default:'bg-ink text-white hover:bg-slate-700',secondary:'bg-accent text-white hover:bg-orange-600',outline:'border border-stone-200 bg-white text-ink hover:bg-stone-50',ghost:'text-ink hover:bg-stone-100'},size:{default:'h-11 px-5',sm:'h-9 px-3',icon:'h-10 w-10'}},defaultVariants:{variant:'default',size:'default'}});
export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement>,VariantProps<typeof styles>{asChild?:boolean}
export const Button=React.forwardRef<HTMLButtonElement,ButtonProps>(({className,variant,size,asChild,type='button',...props},ref)=>{const Component=asChild?Slot:'button';return <Component type={type} ref={ref} className={cn(styles({variant,size,className}))} {...props}/>;});Button.displayName='Button';
