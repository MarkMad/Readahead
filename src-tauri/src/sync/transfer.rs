//! Several books on their way at once: most of the time goes into waiting for the other side to answer.

use tokio::sync::{Semaphore, SemaphorePermit};

const AT_ONCE: usize = 4;
/// How many megabytes of books may be in memory at once. A phone closes an app that takes too much.
const ROOM: u32 = if cfg!(mobile) { 64 } else { 256 };
/// What is set aside for a file of unknown size.
const UNKNOWN: u32 = ROOM / if cfg!(mobile) { 2 } else { 4 };

pub(super) struct Lanes {
    places: Semaphore,
    room: Semaphore,
}

impl Lanes {
    pub(super) fn new() -> Self {
        Self { places: Semaphore::new(AT_ONCE), room: Semaphore::new(ROOM as usize) }
    }

    /// Wait for a turn to move a file of this many bytes. It is over when what this gives is dropped. A file larger than
    /// all the room there is goes alone.
    pub(super) async fn enter(&self, bytes: Option<u64>) -> (SemaphorePermit<'_>, SemaphorePermit<'_>) {
        let megabytes = bytes.map_or(UNKNOWN, |b| u32::try_from(b >> 20).unwrap_or(ROOM).saturating_add(1).min(ROOM));
        const OPEN: &str = "never closed";
        (self.places.acquire().await.expect(OPEN), self.room.acquire_many(megabytes).await.expect(OPEN))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::sync::tests::block_on;
    use futures_util::FutureExt;

    #[test]
    fn a_few_at_once_and_large_ones_alone() {
        block_on(async {
            let lanes = Lanes::new();
            let small = [lanes.enter(Some(10)).await, lanes.enter(Some(0)).await, lanes.enter(Some(1 << 20)).await];
            assert!(lanes.enter(Some(1 << 40)).now_or_never().is_none(), "no room for a huge one beside others");
            let fourth = lanes.enter(Some(10)).await;
            assert!(lanes.enter(Some(10)).now_or_never().is_none(), "four at once");
            drop((small, fourth));
            let huge = lanes.enter(Some(1 << 40)).await;
            assert!(lanes.enter(Some(10)).now_or_never().is_none(), "a huge one goes alone");
            drop(huge);
            assert!(lanes.enter(None).now_or_never().is_some());
        });
    }
}
