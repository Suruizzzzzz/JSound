import React, { useRef, useEffect, useCallback, useMemo, useState } from 'react';
import {
  Modal,
  View,
  Text,
  TouchableOpacity,
  Image,
  ScrollView,
  Platform,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Slider from '@react-native-community/slider';
import { StatusBar } from 'expo-status-bar';
import { Ionicons } from '@expo/vector-icons';
import { usePlayerStore } from '@/store/playerStore';
import { useThemeStore } from '@/store/themeStore';
import { getActiveLineIndex, formatLyricTime } from '@/services/lyricsService';
import { createStyles } from './LyricsModal.styles';

interface LyricsModalProps {
  visible: boolean;
  onClose: () => void;
}

export default function LyricsModal({ visible, onClose }: LyricsModalProps) {
  const currentTrack = usePlayerStore((state) => state.currentTrack);
  const position = usePlayerStore((state) => state.position);
  const duration = usePlayerStore((state) => state.duration);
  const isPlaying = usePlayerStore((state) => state.isPlaying);
  const currentLyrics = usePlayerStore((state) => state.currentLyrics);
  const activeLineIndex = usePlayerStore((state) => state.activeLineIndex);
  const isLyricsLoading = usePlayerStore((state) => state.isLyricsLoading);
  const setActiveLineIndex = usePlayerStore((state) => state.setActiveLineIndex);
  const seekTo = usePlayerStore((state) => state.seekTo);
  const setIsSeeking = usePlayerStore((state) => state.setIsSeeking);
  const togglePlayPause = usePlayerStore((state) => state.togglePlayPause);
  const playNext = usePlayerStore((state) => state.playNext);
  const playPrevious = usePlayerStore((state) => state.playPrevious);

  const theme = useThemeStore((state) => state.theme);
  const mode = useThemeStore((state) => state.mode);
  const insets = useSafeAreaInsets();

  const styles = useMemo(() => createStyles(theme), [theme]);

  // Scroll view ref and layout measurements for accurate auto-centering
  const scrollViewRef = useRef<React.ComponentRef<typeof ScrollView> | null>(null);
  const rowLayoutsRef = useRef<Record<number, { y: number; height: number }>>({});
  const lyricsContentYRef = useRef(0);
  const scrollViewportHeightRef = useRef(0);
  const scrollContentHeightRef = useRef(0);
  const isUserScrollingRef = useRef(false);
  const userScrollResetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Local seeking state for slider
  const [isLocalSeeking, setIsLocalSeeking] = useState(false);
  const [dragDisplayValue, setDragDisplayValue] = useState(0);

  // Logo source for watermark
  const logoSource = useMemo(
    () =>
      mode === 'dark'
        ? require('@/assets/images/logo-dark.png')
        : require('@/assets/images/logo-light.png'),
    [mode]
  );

  const clearUserScrollTimer = useCallback(() => {
    if (userScrollResetTimerRef.current !== null) {
      clearTimeout(userScrollResetTimerRef.current);
      userScrollResetTimerRef.current = null;
    }
  }, []);

  // Center the active lyric row vertically inside the ScrollView viewport
  const centerOnLine = useCallback(
    (index: number, animated = true) => {
      if (
        !visible ||
        index < 0 ||
        !scrollViewRef.current ||
        !currentLyrics?.isSynced ||
        isUserScrollingRef.current ||
        isLocalSeeking
      ) {
        return;
      }

      const rowLayout = rowLayoutsRef.current[index];
      const viewportHeight = scrollViewportHeightRef.current;
      if (!rowLayout || viewportHeight <= 0) {
        return;
      }

      const rowCenterY = lyricsContentYRef.current + rowLayout.y + rowLayout.height / 2;
      const rawTargetY = rowCenterY - viewportHeight / 2;
      const maxScrollY =
        scrollContentHeightRef.current > viewportHeight
          ? scrollContentHeightRef.current - viewportHeight
          : Math.max(0, rawTargetY);
      const targetY = Math.min(Math.max(0, rawTargetY), maxScrollY);

      scrollViewRef.current.scrollTo({
        y: targetY,
        animated,
      });
    },
    [visible, currentLyrics?.isSynced, isLocalSeeking]
  );

  const scheduleResumeAutoCenter = useCallback(() => {
    clearUserScrollTimer();
    userScrollResetTimerRef.current = setTimeout(() => {
      userScrollResetTimerRef.current = null;
      isUserScrollingRef.current = false;
      const latestIndex = usePlayerStore.getState().activeLineIndex;
      if (latestIndex >= 0) {
        centerOnLine(latestIndex, true);
      }
    }, 2500);
  }, [clearUserScrollTimer, centerOnLine]);

  // Reset cached row measurements when track or lyrics change
  useEffect(() => {
    rowLayoutsRef.current = {};
    lyricsContentYRef.current = 0;
  }, [currentTrack?.id, currentLyrics]);

  // Reset user scroll state when modal closes or unmounts
  useEffect(() => {
    if (!visible) {
      isUserScrollingRef.current = false;
      clearUserScrollTimer();
    }
    return () => {
      clearUserScrollTimer();
    };
  }, [visible, clearUserScrollTimer]);

  // Fetch lyrics if missing when modal becomes visible or track changes
  useEffect(() => {
    if (visible && currentTrack && !currentLyrics && !isLyricsLoading) {
      usePlayerStore.getState().fetchLyricsForTrack(
        currentTrack.id,
        currentTrack.title,
        currentTrack.artist,
        currentTrack.duration || 0,
        currentTrack.local_audio_uri
      );
    }
  }, [visible, currentTrack, currentLyrics, isLyricsLoading]);

  // Update active line index on position or lyrics change
  useEffect(() => {
    if (currentLyrics?.isSynced && currentLyrics.lines.length > 0) {
      const newActiveIndex = getActiveLineIndex(currentLyrics.lines, position);
      if (newActiveIndex !== activeLineIndex) {
        setActiveLineIndex(newActiveIndex);
      }
    } else if (activeLineIndex !== -1) {
      setActiveLineIndex(-1);
    }
  }, [position, currentLyrics, activeLineIndex, setActiveLineIndex]);

  // Auto-center whenever activeLineIndex changes or the modal opens
  useEffect(() => {
    if (visible && currentLyrics?.isSynced && activeLineIndex >= 0) {
      centerOnLine(activeLineIndex, true);
    }
  }, [visible, currentLyrics, activeLineIndex, centerOnLine]);

  if (!currentTrack) {
    return null;
  }

  // Render lyric line with tap-to-seek
  const renderLyricLine = (line: { time: number; text: string }, index: number) => {
    const isActive = index === activeLineIndex && currentLyrics?.isSynced;
    const isPast = currentLyrics?.isSynced && line.time >= 0 && line.time < position;

    let textColor: string;
    let opacity: number = 1;

    if (isActive) {
      textColor = theme.textPrimary; // Bright white
    } else if (isPast) {
      textColor = theme.textMuted; // Soft gray for past
      opacity = 0.5;
    } else {
      textColor = theme.textSecondary; // Dimmed for future
      opacity = 0.5;
    }

    return (
      <TouchableOpacity
        key={index}
        style={styles.lyricLine}
        onLayout={(e) => {
          const { y, height } = e.nativeEvent.layout;
          rowLayoutsRef.current[index] = { y, height };
          if (
            visible &&
            currentLyrics?.isSynced &&
            index === usePlayerStore.getState().activeLineIndex
          ) {
            centerOnLine(index, true);
          }
        }}
        onPress={() => {
          if (currentLyrics?.isSynced && line.time >= 0) {
            isUserScrollingRef.current = false;
            clearUserScrollTimer();
            seekTo(line.time);
          }
        }}
        activeOpacity={0.7}
        accessibilityRole="button"
        accessibilityLabel={isActive ? `Current line: ${line.text}` : line.text}
      >
        <Text
          style={[
            styles.lyricText,
            { color: textColor, opacity },
            isActive && styles.activeLyricText,
          ]}
        >
          {line.text || (currentLyrics?.isSynced ? '♪' : '')}
        </Text>
      </TouchableOpacity>
    );
  };

  const sliderValue = isLocalSeeking ? dragDisplayValue : position;
  const maxSliderValue = duration > 0 ? duration : 1;

  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent={false}
      presentationStyle="fullScreen"
      onRequestClose={onClose}
    >
      <View style={styles.container}>
        <StatusBar style={mode === 'dark' ? 'light' : 'dark'} />

        {/* Subtle Cat Logo Background Watermark */}
        <View style={styles.watermarkContainer} pointerEvents="none">
          <Image
            source={logoSource}
            style={styles.watermarkImage}
            resizeMode="contain"
          />
        </View>

        {/* Top Bar: Artwork + Title/Artist on left, Close Button on right */}
        <View
          style={[
            styles.topBar,
            {
              paddingTop: Math.max(insets.top, 16) + 8,
              paddingLeft: Math.max(insets.left, 16),
              paddingRight: Math.max(insets.right, 16),
            },
          ]}
        >
          {/* Track Info */}
          <View style={styles.trackInfo}>
            {currentTrack.local_artwork_uri ? (
              <Image
                source={{ uri: currentTrack.local_artwork_uri }}
                style={styles.topBarArtwork}
                resizeMode="cover"
              />
            ) : (
              <View style={[styles.topBarArtwork, styles.topBarArtworkPlaceholder]}>
                <Ionicons name="musical-note" size={24} color={theme.textMuted} />
              </View>
            )}

            <View style={styles.trackTextContainer}>
              <Text style={styles.trackTitle} numberOfLines={1}>
                {currentTrack.title}
              </Text>
              <Text style={styles.trackArtist} numberOfLines={1}>
                {currentTrack.artist}
              </Text>
            </View>
          </View>

          {/* Close Button */}
          <TouchableOpacity
            style={styles.closeButton}
            onPress={onClose}
            hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
            accessibilityLabel="Close lyrics"
          >
            <Ionicons name="close" size={22} color={theme.textPrimary} />
          </TouchableOpacity>
        </View>

        {/* Lyrics Content Area */}
        <View style={styles.lyricsContainer}>
          {isLyricsLoading ? (
            <View style={styles.loadingContainer}>
              <Text style={styles.loadingText}>Loading lyrics...</Text>
            </View>
          ) : currentLyrics === null || currentLyrics.lines.length === 0 ? (
            <View style={styles.emptyContainer}>
              <Ionicons name="musical-notes-outline" size={48} color={theme.textMuted} />
              <Text style={styles.emptyTitle}>No Lyrics Available</Text>
              <Text style={styles.emptySubtitle}>
                Lyrics couldn&apos;t be found for this track
              </Text>
            </View>
          ) : (
            <ScrollView
              ref={scrollViewRef}
              style={styles.scrollView}
              contentContainerStyle={styles.scrollContent}
              showsVerticalScrollIndicator={false}
              scrollEventThrottle={16}
              bounces={true}
              alwaysBounceVertical={true}
              overScrollMode={Platform.OS === 'android' ? 'always' : 'auto'}
              onLayout={(e) => {
                scrollViewportHeightRef.current = e.nativeEvent.layout.height;
                const currentActive = usePlayerStore.getState().activeLineIndex;
                if (visible && currentLyrics?.isSynced && currentActive >= 0) {
                  centerOnLine(currentActive, false);
                }
              }}
              onContentSizeChange={(_, contentHeight) => {
                scrollContentHeightRef.current = contentHeight;
                const currentActive = usePlayerStore.getState().activeLineIndex;
                if (visible && currentLyrics?.isSynced && currentActive >= 0) {
                  centerOnLine(currentActive, false);
                }
              }}
              onScrollBeginDrag={() => {
                isUserScrollingRef.current = true;
                clearUserScrollTimer();
              }}
              onScrollEndDrag={() => {
                scheduleResumeAutoCenter();
              }}
              onMomentumScrollEnd={() => {
                scheduleResumeAutoCenter();
              }}
            >
              <View
                style={styles.lyricsContent}
                onLayout={(e) => {
                  lyricsContentYRef.current = e.nativeEvent.layout.y;
                  const currentActive = usePlayerStore.getState().activeLineIndex;
                  if (visible && currentLyrics?.isSynced && currentActive >= 0) {
                    centerOnLine(currentActive, false);
                  }
                }}
              >
                {currentLyrics.lines.map(renderLyricLine)}
              </View>

              {/* Fade edge gradients at top and bottom */}
              <View style={styles.fadeTop} pointerEvents="none" />
              <View style={styles.fadeBottom} pointerEvents="none" />
            </ScrollView>
          )}
        </View>

        {/* Bottom Playback Controls */}
        <View
          style={[
            styles.bottomControls,
            {
              paddingBottom: Math.max(insets.bottom + 16, 32),
              paddingLeft: Math.max(insets.left, 24),
              paddingRight: Math.max(insets.right, 24),
            },
          ]}
        >
          <View style={styles.controlsRow}>
            {/* Previous */}
            <TouchableOpacity
              style={styles.controlButton}
              onPress={playPrevious}
              hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
              accessibilityLabel="Previous track"
            >
              <Ionicons name="play-skip-back" size={28} color={theme.textPrimary} />
            </TouchableOpacity>

            {/* Play/Pause */}
            <TouchableOpacity
              style={styles.playPauseButton}
              onPress={togglePlayPause}
              activeOpacity={0.8}
              accessibilityLabel={isPlaying ? 'Pause' : 'Play'}
            >
              <Ionicons
                name={isPlaying ? 'pause' : 'play'}
                size={28}
                color={theme.onPrimary}
                style={isPlaying ? {} : { marginLeft: 3 }}
              />
            </TouchableOpacity>

            {/* Next */}
            <TouchableOpacity
              style={styles.controlButton}
              onPress={playNext}
              hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
              accessibilityLabel="Next track"
            >
              <Ionicons name="play-skip-forward" size={28} color={theme.textPrimary} />
            </TouchableOpacity>
          </View>

          {/* Progress Slider */}
          <View style={styles.progressContainer}>
            <Text style={styles.timeText}>
              {formatLyricTime(sliderValue)}
            </Text>
            <Slider
              style={styles.slider}
              minimumValue={0}
              maximumValue={maxSliderValue}
              value={sliderValue}
              minimumTrackTintColor={theme.primary}
              maximumTrackTintColor={theme.border}
              thumbTintColor={theme.primary}
              onSlidingStart={() => {
                setIsSeeking(true);
                setIsLocalSeeking(true);
              }}
              onValueChange={(val) => {
                setDragDisplayValue(val);
              }}
              onSlidingComplete={async (val) => {
                try {
                  await seekTo(val);
                } finally {
                  setIsLocalSeeking(false);
                  setIsSeeking(false);
                }
              }}
            />
            <Text style={styles.timeText}>
              {formatLyricTime(duration)}
            </Text>
          </View>
        </View>
      </View>
    </Modal>
  );
}