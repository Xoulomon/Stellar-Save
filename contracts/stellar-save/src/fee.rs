//! Fee and treasury arithmetic.
//!
//! Protocol fees use basis points: one basis point is `1 / 10_000` of the
//! unscaled amount. Fee calculations are integer-only and round down (toward
//! zero) to the nearest whole stroop. This avoids minting extra value and
//! keeps fee behavior deterministic across platforms.

/// Number of basis points in a whole (100%).
pub const BASIS_POINTS_PER_WHOLE: i128 = 10_000;

/// Calculate an amount-based fee.
///
/// The result is the floor of `amount * basis_points / 10_000`.
/// Negative amounts and zero basis points return zero; amounts and basis points
/// are capped to `i128::MAX` only for overflow-safe intermediate arithmetic.
pub fn calculate_fee(amount: i128, basis_points: u32) -> i128 {
    if amount <= 0 || basis_points == 0 {
        return 0;
    }

    let bps = i128::from(basis_points);
    let whole = (amount / BASIS_POINTS_PER_WHOLE).saturating_mul(bps);
    let remainder = (amount % BASIS_POINTS_PER_WHOLE)
        .saturating_mul(bps)
        / BASIS_POINTS_PER_WHOLE;
    whole.saturating_add(remainder)
}

/// Ceiling variant for callers that must never undercharge.
///
/// A non-zero remainder is rounded up to the next whole stroop.
pub fn calculate_fee_ceiling(amount: i128, basis_points: u32) -> i128 {
    let floor = calculate_fee(amount, basis_points);
    if amount <= 0 || basis_points == 0 {
        return floor;
    }

    let exact_remainder = (amount % BASIS_POINTS_PER_WHOLE)
        .saturating_mul(i128::from(basis_points))
        % BASIS_POINTS_PER_WHOLE;
    if exact_remainder == 0 {
        floor
    } else {
        floor.saturating_add(1)
    }
}

/// Subtract a fee from an amount, returning zero instead of an invalid payout.
pub fn net_after_fee(amount: i128, fee: i128) -> i128 {
    if amount <= 0 || fee <= 0 {
        amount.max(0)
    } else {
        amount.saturating_sub(fee).max(0)
    }
}

/// Treasury fee value for a fixed-fee configuration.
///
/// Fixed treasury fees are already expressed in stroops. This helper prevents
/// callers from accidentally applying basis-point arithmetic to a fixed fee.
pub fn calculate_treasury_fee(fixed_fee_stroops: i128) -> i128 {
    fixed_fee_stroops.max(0)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rounds_fee_down_to_whole_stroop() {
        assert_eq!(calculate_fee(10_000, 500), 500);
        assert_eq!(calculate_fee(10_001, 500), 500);
        assert_eq!(calculate_fee(1, 500), 0);
    }

    #[test]
    fn ceiling_rounds_only_non_exact_remainders_up() {
        assert_eq!(calculate_fee_ceiling(10_000, 500), 500);
        assert_eq!(calculate_fee_ceiling(10_001, 500), 501);
        assert_eq!(calculate_fee_ceiling(1, 500), 1);
    }

    #[test]
    fn handles_invalid_and_maximum_inputs() {
        assert_eq!(calculate_fee(0, 500), 0);
        assert_eq!(calculate_fee(-1, 500), 0);
        assert_eq!(calculate_fee(i128::MAX, u32::MAX), i128::MAX);
        assert_eq!(net_after_fee(100, 120), 0);
    }
}
