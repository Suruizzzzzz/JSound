import React, { useRef, useEffect, useCallback, useMemo, useState } from 'react';
import {
  Modal,
  View,
  Text,
  TouchableOpacity,
  Image,
  ScrollView,
  SafeAreaView,
  Platform,
} from 'react-native';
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
  const isBuffering = usePlayerStore((state) => state.isBuffering);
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

  const styles = useMemo(() => createStyles(theme), [theme]);

  // Scroll view ref for auto-scroll
  const scrollViewRef = useRef<any>(null);
  const lyricsContainerRef = useRef<any>(null);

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

  // Auto-scroll to active line when it changes
  const scrollToActiveLine = useCallback(() => {
    if (!currentLyrics?.lines.length || !scrollViewRef.current || !lyricsContainerRef.current) {
      return;
    }

    const activeIndex = getActiveLineIndex(currentLyrics.lines, position);

    if (activeIndex !== activeLineIndex && activeIndex >= 0) {
      setActiveLineIndex(activeIndex);

      // Smoothly scroll to center the active line
      // Since we have top padding in scrollContent, we can calculate based on line index
      // lineHeight = lyricText lineHeight (28) + lyricLine vertical padding (6*2) = 40
      const lineHeight = 40;
      const targetOffset = activeIndex * lineHeight;

      scrollViewRef.current.scrollTo({
        y: targetOffset,
        animated: true,
      });
    }
  }, [currentLyrics, position, activeLineIndex, setActiveLineIndex]);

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

  // Trigger scroll when position changes during playback
  useEffect(() => {
    if (isPlaying && !isBuffering && currentLyrics?.isSynced && !isLocalSeeking) {
      scrollToActiveLine();
    }
  }, [position, isPlaying, isBuffering, currentLyrics?.isSynced, scrollToActiveLine, isLocalSeeking]);

  // Also update active line index on position change for highlighting
  useEffect(() => {
    if (currentLyrics?.isSynced && currentLyrics.lines.length > 0) {
      const newActiveIndex = getActiveLineIndex(currentLyrics.lines, position);
      if (newActiveIndex !== activeLineIndex) {
        setActiveLineIndex(newActiveIndex);
      }
    } else {
      setActiveLineIndex(-1);
    }
  }, [position, currentLyrics, activeLineIndex, setActiveLineIndex]);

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
        onPress={() => {
          if (currentLyrics?.isSynced && line.time >= 0) {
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
      <SafeAreaView style={styles.container}>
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
        <View style={styles.topBar}>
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
            >
              <View ref={lyricsContainerRef} style={styles.lyricsContent}>
                {currentLyrics.lines.map(renderLyricLine)}
              </View>

              {/* Fade edge gradients at top and bottom */}
              <View style={styles.fadeTop} pointerEvents="none" />
              <View style={styles.fadeBottom} pointerEvents="none" />
            </ScrollView>
          )}
        </View>

        {/* Bottom Playback Controls */}
        <View style={styles.bottomControls}>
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
      </SafeAreaView>
    </Modal>
  );
}