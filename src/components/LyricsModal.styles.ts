import { StyleSheet, Dimensions } from 'react-native';
import { ThemeColors } from '@/constants/theme';

const { height: SCREEN_HEIGHT } = Dimensions.get('window');

export const createStyles = (theme: ThemeColors) =>
  StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: theme.background,
      position: 'relative',
    },
    watermarkContainer: {
      position: 'absolute',
      top: 0,
      left: 0,
      right: 0,
      bottom: 0,
      justifyContent: 'center',
      alignItems: 'center',
      zIndex: 0,
    },
    watermarkImage: {
      width: 300,
      height: 300,
      opacity: 0.04,
    },

    // Top Bar
    topBar: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: 16,
      paddingTop: 12,
      paddingBottom: 16,
      zIndex: 10,
    },
    closeButton: {
      width: 36,
      height: 36,
      borderRadius: 18,
      backgroundColor: theme.surfaceElevated,
      justifyContent: 'center',
      alignItems: 'center',
      borderWidth: 1,
      borderColor: theme.border,
    },
    trackInfo: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      flex: 1,
      marginRight: 12,
    },
    topBarArtwork: {
      width: 50,
      height: 50,
      borderRadius: 6,
      backgroundColor: theme.surfaceElevated,
      borderWidth: 1,
      borderColor: theme.border,
      overflow: 'hidden',
    },
    topBarArtworkPlaceholder: {
      justifyContent: 'center',
      alignItems: 'center',
    },
    trackTextContainer: {
      flex: 1,
      minWidth: 0,
    },
    trackTitle: {
      fontSize: 15,
      fontWeight: '700',
      color: theme.textPrimary,
    },
    trackArtist: {
      fontSize: 12,
      fontWeight: '500',
      color: theme.textSecondary,
      marginTop: 1,
    },

    // Lyrics Container
    lyricsContainer: {
      flex: 1,
      zIndex: 5,
    },

    // Loading State
    loadingContainer: {
      flex: 1,
      justifyContent: 'center',
      alignItems: 'center',
    },
    loadingText: {
      fontSize: 14,
      color: theme.textSecondary,
    },

    // Empty State
    emptyContainer: {
      flex: 1,
      justifyContent: 'center',
      alignItems: 'center',
      paddingHorizontal: 40,
    },
    emptyTitle: {
      fontSize: 18,
      fontWeight: '600',
      color: theme.textPrimary,
      marginTop: 16,
      textAlign: 'center',
    },
    emptySubtitle: {
      fontSize: 14,
      color: theme.textSecondary,
      marginTop: 6,
      textAlign: 'center',
    },

    // Scroll View
    scrollView: {
      flex: 1,
    },
    scrollContent: {
      flexGrow: 1,
      paddingHorizontal: 24,
      paddingTop: SCREEN_HEIGHT * 0.42,
      paddingBottom: SCREEN_HEIGHT * 0.45,
    },
    lyricsContent: {
      alignItems: 'flex-start',
    },

    // Lyric Lines
    lyricLine: {
      width: '100%',
      paddingVertical: 6,
      minHeight: 28,
      alignItems: 'flex-start',
      justifyContent: 'center',
    },
    lyricText: {
      fontSize: 22,
      lineHeight: 28,
      textAlign: 'left',
      maxWidth: '100%',
      fontWeight: '700',
    },
    activeLyricText: {
      // Glow effect removed for a cleaner look as per dense reference, but keeping highlight
    },

    // Fade Edges
    fadeTop: {
      position: 'absolute',
      top: 0,
      left: 0,
      right: 0,
      height: 100,
      zIndex: 2,
    },
    fadeBottom: {
      position: 'absolute',
      bottom: 0,
      left: 0,
      right: 0,
      height: 100,
      zIndex: 2,
    },

    // Bottom Controls
    bottomControls: {
      paddingHorizontal: 24,
      paddingBottom: 32,
      paddingTop: 16,
      backgroundColor: theme.background,
      zIndex: 10,
    },
    controlsRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: 20,
      paddingHorizontal: 16,
    },
    controlButton: {
      width: 44,
      height: 44,
      justifyContent: 'center',
      alignItems: 'center',
    },
    playPauseButton: {
      width: 56,
      height: 56,
      borderRadius: 28,
      backgroundColor: theme.primary,
      justifyContent: 'center',
      alignItems: 'center',
      shadowColor: '#000000',
      shadowOffset: { width: 0, height: 2 },
      shadowOpacity: 0.2,
      shadowRadius: 4,
      elevation: 4,
    },

    // Progress Bar (Slider)
    progressContainer: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
    },
    slider: {
      flex: 1,
      height: 40,
    },
    timeText: {
      fontSize: 12,
      fontWeight: '600',
      color: theme.textSecondary,
      minWidth: 35,
      textAlign: 'center',
    },
  });