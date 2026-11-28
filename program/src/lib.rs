//! OneDebit: an immutable settlement receipt for a buyer-scoped order.
#![allow(unexpected_cfgs, deprecated)]
use solana_program::{
    account_info::{next_account_info, AccountInfo},
    declare_id, entrypoint, entrypoint::ProgramResult, msg,
    program::{invoke, invoke_signed}, program_error::ProgramError,
    program_pack::Pack, pubkey::Pubkey, rent::Rent,
    system_instruction, system_program, sysvar::Sysvar,
};
use spl_token::state::{Account as TokenAccount, Mint};

declare_id!("5tYZusuSXshSAVEttWXVwWb4BGepsuyGS3BZ2fcmopvF");
entrypoint!(process_instruction);

const PREFIX: &[u8] = b"onedebit-v1";
const TAG: &[u8; 8] = b"ONEDEB01";
const ORDER_LEN: usize = 32;
const RECEIPT_LEN: usize = 8 + 32 * 5 + 8;
const CONFLICT: u32 = 41;

pub fn process_instruction(program: &Pubkey, accounts: &[AccountInfo], data: &[u8]) -> ProgramResult {
    // v1 instruction: version, order identifier, amount in base units, request hash.
    if data.len() != 73 || data[0] != 1 {
        return Err(ProgramError::InvalidInstructionData);
    }
    let order = &data[1..1 + ORDER_LEN];
    let amount = u64::from_le_bytes(data[33..41].try_into().unwrap());
    if amount == 0 {
        return Err(ProgramError::InvalidArgument);
    }
    let mut iter = accounts.iter();
    let buyer = next_account_info(&mut iter)?;
    let source = next_account_info(&mut iter)?;
    let destination = next_account_info(&mut iter)?;
    let mint = next_account_info(&mut iter)?;
    let receipt = next_account_info(&mut iter)?;
    let system = next_account_info(&mut iter)?;
    let token = next_account_info(&mut iter)?;
    if !buyer.is_signer {
        return Err(ProgramError::MissingRequiredSignature);
    }
    if *system.key != system_program::id() || *token.key != spl_token::id() {
        return Err(ProgramError::IncorrectProgramId);
    }
    let (expected, bump) = Pubkey::find_program_address(&[PREFIX, buyer.key.as_ref(), order], program);
    if expected != *receipt.key {
        return Err(ProgramError::InvalidSeeds);
    }
    // Destination is the quoted merchant token account, not an arbitrary display name.
    let mut terms = [0u8; RECEIPT_LEN];
    terms[0..8].copy_from_slice(TAG);
    terms[8..40].copy_from_slice(buyer.key.as_ref());
    terms[40..72].copy_from_slice(order);
    terms[72..104].copy_from_slice(destination.key.as_ref());
    terms[104..136].copy_from_slice(mint.key.as_ref());
    terms[136..144].copy_from_slice(&amount.to_le_bytes());
    terms[144..176].copy_from_slice(&data[41..73]);

    if receipt.owner == program {
        if receipt.try_borrow_data()?.as_ref() != terms {
            return Err(ProgramError::Custom(CONFLICT));
        }
        msg!("Existing settled order: no transfer");
        return Ok(());
    }
    if receipt.owner != &system_program::id() || !receipt.data_is_empty() {
        return Err(ProgramError::IllegalOwner);
    }
    for account in [source, destination, mint] {
        if account.owner != token.key {
            return Err(ProgramError::IncorrectProgramId);
        }
    }
    let from = TokenAccount::unpack(&source.try_borrow_data()?)?;
    let to = TokenAccount::unpack(&destination.try_borrow_data()?)?;
    let decimals = Mint::unpack(&mint.try_borrow_data()?)?.decimals;
    if from.owner != *buyer.key || from.mint != *mint.key || to.mint != *mint.key ||
        to.owner == *buyer.key || source.key == destination.key {
        return Err(ProgramError::InvalidAccountData);
    }

    let seeds: &[&[u8]] = &[PREFIX, buyer.key.as_ref(), order, &[bump]];
    let deposit = Rent::get()?.minimum_balance(RECEIPT_LEN);
    let top_up = deposit.saturating_sub(receipt.lamports());
    if top_up > 0 {
        invoke(&system_instruction::transfer(buyer.key, receipt.key, top_up),
               &[buyer.clone(), receipt.clone(), system.clone()])?;
    }
    invoke_signed(&system_instruction::allocate(receipt.key, RECEIPT_LEN as u64),
                  &[receipt.clone(), system.clone()], &[seeds])?;
    invoke_signed(&system_instruction::assign(receipt.key, program),
                  &[receipt.clone(), system.clone()], &[seeds])?;
    let transfer = spl_token::instruction::transfer_checked(token.key, source.key, mint.key,
        destination.key, buyer.key, &[], amount, decimals)?;
    invoke(&transfer, &[source.clone(), mint.clone(), destination.clone(), buyer.clone(), token.clone()])?;
    receipt.try_borrow_mut_data()?.copy_from_slice(&terms);
    msg!("New settled order: paid once");
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn malformed_orders_fail_before_accounts_are_accessed() {
        for data in [vec![],vec![1;72],vec![2;73],vec![1;74]] {
            assert_eq!(process_instruction(&id(), &[], &data),Err(ProgramError::InvalidInstructionData));
        }
        let mut empty_price=[0u8;73];
        empty_price[0]=1;
        assert_eq!(process_instruction(&id(), &[], &empty_price),Err(ProgramError::InvalidArgument));
    }
}
